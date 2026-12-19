import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTheme, THEME_COLORS, THEME_MODES, FROST_LEVELS } from '../src/services/kazumi/theme.js';
import { normalizeCoverUrl, seasonRange, normalizeBangumiSubject } from '../src/services/kazumi/bangumi.js';
import {
  BUILTIN_RULES,
  evalJsonFirst,
  evalXPathNodes,
  parseHtmlTree,
  nodeText,
  resolveUrl,
  normalizeEpisodeUrl,
  extractMediaFromHtml,
  unpackPacker,
  selectBestM3u8Variant,
  normalizeRule,
  formatSpeedText,
  normalizeRuleCoverUrl,
  mergeSearchHits,
  buildMaccmsPlayerScriptUrl,
  computeStreamQualityScore,
  sortSourcesByQuality,
  inspectMediaHeadHex
} from '../src/services/kazumi/rules.js';
import { executeHtmlInSandbox, polyfillAtob, polyfillBtoa, decodeEmbeddedMediaUrl } from '../src/services/kazumi/js_sandbox.js';
import {
  upsertCollect, findCollect, normalizeCollects,
  pushHistory, pruneHistory, findAnimeHistory, findEpisodeResumeMs,
  RECENT_HISTORY_LIMIT, RECENT_STREAM_CACHE_LIMIT,
  pushAnimeStreamCache, pruneAnimeStreamCache, findAnimeStreamCache,
  pushSearchHistory, normalizeSettings
} from '../src/services/kazumi/library.js';
import { buildProfile, detectModelFromText, DEVICE_PRESETS } from '../src/services/device_profile.js';
import { buildLayout, layoutStyles, GRID_GAP, GRID_PAD_LEFT } from '../src/services/layout.js';
import {
  loadDataCache, saveDataCache, clearDataCache, getDataCacheStats,
  getCalendarFromCache, setCalendarInCache, CALENDAR_TTL_MS,
  getPopularFromCache, setPopularInCache,
  getDetailFromCache, setDetailInCache
} from '../src/services/kazumi/data_cache.js';
import {
  OFFLINE_CACHE_DIR, formatBytes, toFilePlayUrl,
  resolveDownloadPlan,
  parseM3u8Segments, findCachedEpisode, listCachedEpisodesForAnime,
  verifyVideoCacheItems, startEpisodeOfflineDownload, cleanupOrphanTmpFiles
} from '../src/services/kazumi/offline_cache.js';
import {
  COVER_CACHE_DIR, coverPathForUrl, resolveCoverSrc,
  verifyCoverCache, pruneCoverCache, getCoverCacheStats
} from '../src/services/kazumi/cover_cache.js';
import {
  BUILTIN_PLAYER_PAGE,
  isLocalPlayUrl,
  toNativeInput,
  isSafeInput,
  resetPlayerModuleCache,
  openSession,
  pause as playerPause,
  resume as playerResume,
  seek as playerSeek,
  setRate as playerSetRate,
  setVideoZoom,
  getConnectedBluetoothMac,
  launchBuiltinPlayer,
  SYSTEM_VIDEO_PLAYER_APPID,
  playWithSystemPlayer
} from '../src/services/player.js';
import {
  SEEK_BAR_MAX,
  seekRatioFromValue,
  snapVideoScale,
  clampVideoPan,
  pinchScaleFromPoints,
  pinchPanFromPoints
} from '../src/services/play_chrome.js';

// 1. BiliNext 风格磨砂玻璃 + 圆角主题系统
assert.ok(THEME_COLORS.length >= 6);
assert.equal(THEME_MODES.length, 3);
assert.equal(FROST_LEVELS.length, 3);
const thOled = buildTheme('green', 'oled', 'standard');
const thDark = buildTheme('pink', 'dark', 'light');
const thLight = buildTheme('cyan', 'light', 'deep');
assert.equal(thOled.bg, '#000000');
assert.ok(thOled.s.card.backgroundColor.startsWith('rgba('));
assert.ok(thOled.s.card.borderTopColor.startsWith('rgba('));
assert.ok(thOled.s.tabOn.backgroundColor.startsWith('rgba(52,211,153,'));
assert.equal(thDark.frostId, 'light');
assert.equal(thLight.isLight, true);
assert.equal(thLight.frostId, 'deep');

// 2. 内置播放器（BiliNext player2：离线 + 在线统一、蓝牙 A2DP、倍速、双指缩放与移动）
assert.equal(BUILTIN_PLAYER_PAGE, 'player');
assert.equal(isSafeInput('https://cdn.example.com/ep1.m3u8?token=abc'), true);
assert.equal(isSafeInput('file:///userdisk/kazumi_cache/ep1.ts'), true);
assert.equal(isSafeInput('/userdisk/kazumi_cache/ep1.ts'), true);
assert.equal(isSafeInput('javascript:alert(1)'), false);
assert.equal(isSafeInput('https://a.com/1.mp4\nrm -rf /'), false);
assert.equal(toNativeInput('file:///userdisk/kazumi_cache/ep1.ts'), '/userdisk/kazumi_cache/ep1.ts');

const calls = [];
resetPlayerModuleCache({
  open: (...a) => { calls.push(['open', a]); return { ok: true }; },
  pause: () => { calls.push(['pause']); return { ok: true }; },
  resume: () => { calls.push(['resume']); return { ok: true }; },
  seek: (ms) => { calls.push(['seek', ms]); return { ok: true }; },
  setRate: (r) => { calls.push(['setRate', r]); return { ok: true }; },
  setZoom: (x, y, w, h) => { calls.push(['setZoom', x, y, w, h]); return { ok: true }; },
  btStatus: async () => ({ ok: true, connected: true, pcm: 'bluealsa:DEV=12:34:56:78:9A:BC,PROFILE=a2dp', mac: '12:34:56:78:9A:BC' })
});
const macFromBtStatus = await getConnectedBluetoothMac();
assert.equal(macFromBtStatus, '12:34:56:78:9A:BC');
const openRes = await openSession({
  input: 'file:///userdisk/kazumi_cache/ep1.ts',
  rect: { x: 0, y: 0, width: 220, height: 390 },
  audioDevice: 'bluealsa:DEV=12:34:56:78:9A:BC,PROFILE=a2dp'
});
assert.equal(openRes.ok, true);
assert.equal(calls[0][0], 'open');
assert.equal(calls[0][1][0], '/userdisk/kazumi_cache/ep1.ts');
await playerPause();
await playerResume();
await playerSeek(45000);
await playerSetRate(1.5);
await setVideoZoom(10, 20, 300, 500);
assert.deepEqual(calls.slice(1), [
  ['pause'],
  ['resume'],
  ['seek', 45000],
  ['setRate', 1.5],
  ['setZoom', 10, 20, 300, 500]
]);
resetPlayerModuleCache(null);

// 在线播放：同步蓝牙 A2DP 路由 + 拉起系统播放器（8001661999525016）
let sysTarget = '';
let sysOpts = null;
let audioRouteCalls = [];
const sysPlayRes = await playWithSystemPlayer('https://cdn.test/video.m3u8', '葬送的芙莉莲 · 第1集', {
  videoRef: { setAudioDeviceType: (t, m) => audioRouteCalls.push([t, m]) },
  getMacFn: async () => '12:34:56:78:9A:BC',
  navFn: (target, opts) => { sysTarget = target; sysOpts = opts; }
});
assert.equal(sysPlayRes.ok, true);
assert.equal(sysTarget, 'falcon://' + SYSTEM_VIDEO_PLAYER_APPID + '/index');
assert.equal(sysOpts.url, 'https://cdn.test/video.m3u8');
assert.deepEqual(audioRouteCalls, [[4, '12:34:56:78:9A:BC']]);

let navTarget = '';
let navOpts = null;
const offlineLaunch = launchBuiltinPlayer('file:///userdisk/kazumi_cache/ep1.mp4', '葬送的芙莉莲 · 第1集', {
  durationMs: 1420000
}, (target, opts) => { navTarget = target; navOpts = opts; });
assert.equal(offlineLaunch.ok, true);
assert.equal(offlineLaunch.builtin, true);
assert.equal(offlineLaunch.offline, true);
assert.equal(navTarget, 'player');
assert.equal(navOpts.url, 'file:///userdisk/kazumi_cache/ep1.mp4');

// 确认内置播放器 libjsapi_player*.so 与 libjsapi_httpjson.so 多机型目录完整存在
const repoRoot = fileURLToPath(new URL('..', import.meta.url));
for (const sub of ['', 'arm64', 'arm64-y01', 'arm64-y01_1', 'arm64-y02', 'arm64-y02_1']) {
  for (const so of ['libjsapi_httpjson.so', 'libjsapi_player.so', 'libjsapi_player2.so']) {
    const p = sub ? path.join(repoRoot, 'libs', sub, so) : path.join(repoRoot, 'libs', so);
    assert.equal(fs.existsSync(p), true, 'missing ' + p);
  }
}

// 3. Bangumi
const covMirror = normalizeCoverUrl('https://lain.bgm.tv/pic/cover/c/11/22/123.jpg', 'mirror');
assert.ok(covMirror.includes('wsrv.nl') && covMirror.includes('output=jpg'));
assert.equal(normalizeCoverUrl('https://lain.bgm.tv/a.jpg', 'direct'), 'https://lain.bgm.tv/a.jpg');
const sr = seasonRange(0, '2026-12-02');
assert.equal(sr.start, '2026-10-01');
assert.equal(sr.end, '2027-01-01');
const subj = normalizeBangumiSubject({ id: 42, name: 'Test', name_cn: '测试番', rating: { score: 8.45 } }, 'mirror');
assert.equal(subj.score, 8.5);

// 4. Kazumi 全量规则与流解析算法
assert.ok(BUILTIN_RULES.length >= 10);
assert.equal(resolveUrl('https://a.com/x/y', '/v/1'), 'https://a.com/v/1');
assert.equal(resolveUrl('https://www.agedm.io/', 'http://www.agedm.io/detail/1'), 'https://www.agedm.io/detail/1');
assert.equal(normalizeEpisodeUrl('https://a.com/', '/play/1?'), 'https://a.com/play/1');
assert.equal(normalizeRule({ name: 'old', deprecated: true }), null);
assert.equal(evalJsonFirst({ data: { list: [{ url: 'https://v.mp4' }] } }, '$.data.list[0].url'), 'https://v.mp4');

// XPath: 并集 | + parent:: + following-sibling:: + preceding-sibling:: + text()='1'（DM84 真实规则）
const dm84Tree = parseHtmlTree('<div id="play_list"><ul><li><a href="/p/0">PV</a></li><li><a href="/p/1">1</a></li><li><a href="/p/2">2</a></li></ul></div>');
const dm84Road = evalXPathNodes(dm84Tree, "//div[@id='play_list']/ul")[0];
const dm84Eps = evalXPathNodes(dm84Road, "//a[text()='1']/parent::li/a | //a[text()='1']/parent::li/following-sibling::li/a | //a[text()='1']/parent::li/preceding-sibling::li/a");
assert.deepEqual(dm84Eps.map((n) => nodeText(n)), ['1', '2', 'PV']);

// XPath: ancestor:: + |（xzh 真实规则） + or/and/not
const xzhTree = parseHtmlTree('<html><head><link rel="canonical" href="/anime/99"></head><body><div class="episode-grid"><button>1</button><a href="/ep/2" class="ep">2</a></div></body></html>');
const xzhGrid = evalXPathNodes(xzhTree, "//div[@class='episode-grid']")[0];
const xzhLinks = evalXPathNodes(xzhGrid, "//button/ancestor::html//link[@rel='canonical'] | //a");
assert.equal(xzhLinks.length, 2);
assert.equal(xzhLinks[0].attrs.href, '/anime/99');
assert.equal(xzhLinks[1].attrs.href, '/ep/2');

// MacCMS encrypt=1 (%u unescape) & encrypt=2 (Base64 + unescape)
const enc2Val = polyfillBtoa(encodeURIComponent('https://cdn.maccms.test/ep1.m3u8'));
const mac2 = extractMediaFromHtml('<script>var player_aaaa={"encrypt":2,"url":"' + enc2Val + '"};</script>', 'https://site.test/play/1');
assert.equal(mac2.url, 'https://cdn.maccms.test/ep1.m3u8');

// iframe 查询串直提（对齐 Kazumi decodeVideoSource）
const ifrQ = extractMediaFromHtml('<iframe src="https://player.test/?url=https%3A%2F%2Fcdn.test%2Fstream%2Findex.m3u8"></iframe>', 'https://site.test/');
assert.equal(ifrQ.url, 'https://cdn.test/stream/index.m3u8');
assert.equal(decodeEmbeddedMediaUrl('https://p.test/embed?v=' + polyfillBtoa('https://v.test/a.mp4')), 'https://v.test/a.mp4');

// #EXTM3U 直嗅 & Master M3U8 最优码率选择（对齐 Kazumi M3u8Parser）
const extHit = extractMediaFromHtml('#EXTM3U\n#EXTINF:6.0,\nseg0.ts\n', 'https://api.test/stream?id=77');
assert.equal(extHit.url, 'https://api.test/stream?id=77');
const masterM3u8 = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360\n360p/index.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=2800000,RESOLUTION=1920x1080\n1080p/index.m3u8\n';
assert.equal(selectBestM3u8Variant(masterM3u8, 'https://cdn.test/master.m3u8'), 'https://cdn.test/1080p/index.m3u8');

// Dean Edwards Packer 解包
const packed = "eval(function(p,a,c,k,e,d){return p}('0 1=\"2://3.4/5.6\";',7,7,'var|playurl|https|cdn|test|ep1|m3u8'.split('|'),0,{}))";
assert.ok(unpackPacker(packed).includes('https://cdn.test/ep1.m3u8'));
assert.equal(extractMediaFromHtml('<script>' + packed + '</script>', 'https://site.test/').url, 'https://cdn.test/ep1.m3u8');

// 5. 多机型适配（X6 Pro / X7 Pro / X7 / P5）与网格防掉行校验
assert.equal(detectModelFromText('YDPX6Pro'), 'x6p');
assert.equal(detectModelFromText('YDPX7Pro'), 'x7p');
assert.equal(detectModelFromText('RK3562_Y02'), 'x7p');
assert.equal(detectModelFromText('YDPX7'), 'x7');
assert.equal(detectModelFromText('YDPY01'), 'x7');
assert.equal(detectModelFromText('YDPP5 Almond'), 'p5');

for (const [key, exp] of [
  ['x6p', { w: 960, h: 266, model: 'YDPX6Pro' }],
  ['x7p', { w: 936, h: 280, model: 'YDPX7Pro' }],
  ['x7',  { w: 960, h: 266, model: 'YDPX7' }],
  ['p5',  { w: 960, h: 266, model: 'YDPP5' }]
]) {
  const prof = buildProfile({ env: { width: 480, height: 960, model: exp.model } });
  assert.equal(prof.name, key, 'model mismatch for ' + key);
  assert.equal(prof.logical.width, exp.w, 'width mismatch for ' + key);
  assert.equal(prof.logical.height, exp.h, 'height mismatch for ' + key);
  assert.equal(prof.source, 'model'); // 480x960 物理面板被正确过滤
  const L = layoutStyles(buildLayout(prof.logical.width, prof.logical.height));
  const usedRowW = GRID_PAD_LEFT + L.num.cols * (L.num.card + GRID_GAP);
  assert.ok(usedRowW < prof.logical.width - 72, key + ' grid row overflow: ' + usedRowW);
}

// 6. Library & Settings
const cols = upsertCollect([], { id: 1, name: 'A' }, 'watching');
assert.equal(cols.length, 1);
assert.equal(upsertCollect(cols, { id: 1 }, 'none').length, 0);
assert.equal(pushHistory([], { key: 'k1', name: 'A', epName: '1' }).length, 1);
assert.deepEqual(pushSearchHistory(['a', 'b'], 'a'), ['a', 'b']);
assert.equal(normalizeSettings({ themeMode: 'oled', frostLevel: 'deep' }).frostLevel, 'deep');
assert.equal(formatSpeedText(1536), '1.5 MB/s');
assert.equal(formatSpeedText(420), '420 KB/s');

// 7. QuickJS Browser JS Sandbox（含 URLSearchParams / XGPlayer / flvjs / DPlayer / Hls）
assert.equal(polyfillAtob(polyfillBtoa('https://cdn.test/a.m3u8')), 'https://cdn.test/a.m3u8');
const sb1 = await executeHtmlInSandbox(
  '<meta id="k1" content="aHR0cHM6Ly9jZG4udGVzdC9wbGF5Lm0zdTg="><script>var k = document.getElementById("k1").getAttribute("content"); new DPlayer({ video: { url: atob(k) } });</script>',
  'https://play.test/ep/1'
);
assert.equal(sb1.ok, true);
assert.equal(sb1.url, 'https://cdn.test/play.m3u8');

const sb2 = await executeHtmlInSandbox(
  '<script>var h = new Hls(); h.loadSource("https://edge.test/live/" + ["1080p", "index.m3u8"].join("/"));</script>',
  'https://play.test/ep/2'
);
assert.equal(sb2.ok, true);
assert.equal(sb2.url, 'https://edge.test/live/1080p/index.m3u8');

const sb3 = await executeHtmlInSandbox(
  '<script>var u = new URL(location.href).searchParams.get("v"); new XGPlayer({ url: u });</script>',
  'https://play.test/ep/3?v=https%3A%2F%2Fcdn.xg.test%2Fep3.mp4'
);
assert.equal(sb3.ok, true);
assert.equal(sb3.url, 'https://cdn.xg.test/ep3.mp4');

const sb4 = await executeHtmlInSandbox(
  '<script>flvjs.createPlayer({ type: "flv", url: "https://cdn.flv.test/live.flv" });</script>',
  'https://play.test/ep/4'
);
assert.equal(sb4.ok, true);
assert.equal(sb4.url, 'https://cdn.flv.test/live.flv');

// 8. Cover normalization & cross-source search hit merging
assert.equal(
  normalizeRuleCoverUrl('//img.test/a.webp', 'https://www.agedm.io/'),
  'https://wsrv.nl/?url=img.test%2Fa.webp&w=360&output=jpg'
);
const rA = { name: 'giriGiriLove', baseURL: 'https://anime.girigirilove.com', speedKBps: 900 };
const rB = { name: 'AGE', baseURL: 'https://www.agedm.io', speedKBps: 500 };
const merged = mergeSearchHits([
  { ruleName: 'giriGiriLove', rule: rA, name: '葬送的芙莉莲 第二季', src: '26879', cover: 'https://wsrv.nl/?url=a.webp&w=360&output=jpg' },
  { ruleName: 'AGE', rule: rB, name: '葬送的芙莉莲 第2季', src: 'https://www.agedm.io/detail/20260029', cover: 'https://gimg4.baidu.com/cover.jpg' },
  { ruleName: 'AGE', rule: rB, name: '葬送的芙莉莲', src: 'https://www.agedm.io/detail/20230207', cover: 'https://gimg2.baidu.com/cover1.jpg' }
], [rA, rB], '葬送的芙莉莲');
assert.equal(merged.length, 2);
const s2 = merged.find((x) => x.sources.length === 2);
assert.ok(s2);
assert.equal(s2.cover, 'https://gimg4.baidu.com/cover.jpg');

// 9. Watch progress retention & MacCMS player script URL builder
const watchingCols = [{ id: 101, name: '追番A', nameCn: '追番A', collectType: 'watching' }];
let hist = [];
hist = pushHistory(hist, { subjectId: 101, name: '追番A', epIdx: 2, epName: '第3集', positionMs: 125000, durationMs: 1400000 }, watchingCols);
for (let i = 1; i <= 14; i++) {
  hist = pushHistory(hist, { subjectId: 200 + i, name: '普通番' + i, epIdx: 0, epName: '第1集', positionMs: 60000, durationMs: 1400000 }, watchingCols);
}
assert.equal(hist.length, 1 + RECENT_HISTORY_LIMIT);
assert.equal(findEpisodeResumeMs(hist, { id: 101, name: '追番A' }, 2), 125000);
assert.equal(findAnimeHistory(hist, { id: 201 }), null);
assert.ok(findAnimeHistory(hist, { id: 214 }));
const afterUncollect = pruneHistory(hist, []);
assert.equal(afterUncollect.length, RECENT_HISTORY_LIMIT);

const lmmJs = "MacPlayer.Html = '<iframe src=\"https://dp.no3acg.com/player/ec.php?code=qw&if=1&from=lmm&url='+MacPlayer.PlayUrl+'\"></iframe>';";
assert.equal(
  buildMaccmsPlayerScriptUrl(lmmJs, { from: 'lmm', id: '32644', url: 'https://www.lmm85.com/play/6067_1_1.html' }, 'https://www.7sefun.top/vodplay/32644-1-1.html'),
  'https://dp.no3acg.com/player/ec.php?code=qw&if=1&from=lmm&url=https%3A%2F%2Fwww.lmm85.com%2Fplay%2F6067_1_1.html'
);

// 10. 追番收藏修复（支持规则直搜 id=0 番剧 + 全量不截断 + 跨源去重）
let colsAll = [];
colsAll = upsertCollect(colsAll, { id: 0, name: '葬送的芙莉莲', nameCn: '葬送的芙莉莲' }, 'watching');
assert.equal(colsAll.length, 1);
assert.ok(findCollect(colsAll, { id: 0, name: '葬送的芙莉莲' }));
assert.ok(findCollect(colsAll, { id: 400602, nameCn: '葬送的芙莉莲' }));
colsAll = upsertCollect(colsAll, { id: 400602, nameCn: '葬送的芙莉莲' }, 'wish');
assert.equal(colsAll.length, 1);
assert.equal(colsAll[0].id, 400602);
assert.equal(colsAll[0].collectType, 'wish');
const manyCols = [];
for (let i = 1; i <= 125; i++) {
  manyCols.push({ id: 1000 + i, name: '追番' + i, nameCn: '追番' + i, collectType: i % 2 ? 'watching' : 'wish', at: i });
}
assert.equal(normalizeCollects(manyCols).length, 125);

// 11. 单番可用流测速综合评分（高带宽 + 低延迟优先）与缓存保留策略（追番全量 + 最近 10 条）
const scored = sortSourcesByQuality([
  { key: 'fail', label: 'Fail', available: false, speedKBps: 0, latencyMs: 0 },
  { key: 'slowBw', label: 'LowBW', available: true, speedKBps: 150, latencyMs: 150 },
  { key: 'highLat', label: 'HighLat', available: true, speedKBps: 2000, latencyMs: 2800 },
  { key: 'balanced', label: 'Balanced', available: true, speedKBps: 1500, latencyMs: 200 },
  { key: 'good', label: 'Good', available: true, speedKBps: 800, latencyMs: 300 }
]);
assert.equal(scored[0].key, 'balanced');
assert.equal(scored[1].key, 'good');
assert.equal(scored[scored.length - 1].key, 'fail');
assert.ok(computeStreamQualityScore(scored[0]) > computeStreamQualityScore(scored[2]));

const allCollectTypes = [
  { id: 101, name: '追番A', nameCn: '追番A', collectType: 'watching' },
  { id: 102, name: '追番B', nameCn: '追番B', collectType: 'wish' }
];
let streamCache = [];
streamCache = pushAnimeStreamCache(streamCache, {
  subjectId: 101, name: '追番A', at: 100,
  sources: [{ ruleName: 'AGE', src: '/1', available: true, speedKBps: 1200, latencyMs: 180, qualityScore: 82 }]
}, allCollectTypes);
streamCache = pushAnimeStreamCache(streamCache, {
  subjectId: 102, name: '追番B', at: 101,
  sources: [{ ruleName: 'DM84', src: '/2', available: true, speedKBps: 900, latencyMs: 220, qualityScore: 76 }]
}, allCollectTypes);
for (let i = 1; i <= 14; i++) {
  streamCache = pushAnimeStreamCache(streamCache, {
    subjectId: 300 + i, name: '临时番' + i, at: 200 + i,
    sources: [{ ruleName: 'AGE', src: '/t/' + i, available: true, speedKBps: 600, latencyMs: 300, qualityScore: 65 }]
  }, allCollectTypes);
}
assert.equal(RECENT_STREAM_CACHE_LIMIT, RECENT_HISTORY_LIMIT);
assert.equal(streamCache.length, 2 + RECENT_STREAM_CACHE_LIMIT);
assert.ok(findAnimeStreamCache(streamCache, { id: 101 }));
assert.ok(findAnimeStreamCache(streamCache, { id: 102 }));
assert.equal(findAnimeStreamCache(streamCache, { id: 301 }), null);
assert.ok(findAnimeStreamCache(streamCache, { id: 314 }));
assert.equal(pruneAnimeStreamCache(streamCache, []).length, RECENT_STREAM_CACHE_LIMIT);

// 12. 首次启动不再自动测速（静态校验 index.vue）
const indexVueText = fs.readFileSync(path.join(repoRoot, 'src/pages/index/index.vue'), 'utf8');
const initMatch = /async initApp\(\)\s*\{[\s\S]*?\n\s{4}\},/.exec(indexVueText);
assert.ok(initMatch, 'initApp not found');
assert.equal(initMatch[0].includes('runRuleAvailabilityCheck'), false, 'initApp must not auto speedtest on startup');
assert.equal(initMatch[0].includes('showProbeModal = true'), false, 'initApp must not show probe modal on startup');

// 13. 页面数据缓存（时间表 / 推荐 / 详情 TTL 与统计清理）
let dc = setCalendarInCache(null, '2026-10-01', [[{ id: 1, name: 'A' }], [], [], [], [], [], []], 1000);
const calHit = getCalendarFromCache(dc, '2026-10-01', 2000);
assert.ok(calHit && !calHit.expired);
const calStale = getCalendarFromCache(dc, '2026-10-01', 1000 + CALENDAR_TTL_MS + 1);
assert.ok(calStale && calStale.expired);
dc = setPopularInCache(dc, '', [{ id: 2, name: 'B' }], false, 2000);
assert.equal(getPopularFromCache(dc, '', 3000).items[0].id, 2);
dc = setDetailInCache(dc, 400602, { id: 400602, nameCn: '芙莉莲', summary: '简介' }, 3000);
assert.equal(getDetailFromCache(dc, 400602, 4000).item.summary, '简介');
assert.equal(getDataCacheStats(dc).totalCount, 3);
const clearedDc = await clearDataCache();
assert.equal(getDataCacheStats(clearedDc).totalCount, 0);

// 14. 离线视频缓存（本地 file:// 安全路径、M3U8 分片解析、文件校验、下载启动）
assert.equal(isSafeInput('file:///userdisk/kazumi_cache/ep1.ts'), true);
assert.equal(isSafeInput('file:///userdisk/kazumi_cache/../etc/passwd'), false);
assert.equal(toFilePlayUrl('/userdisk/kazumi_cache/a.mp4'), 'file:///userdisk/kazumi_cache/a.mp4');
assert.equal(formatBytes(1536), '1.5 KB');
assert.equal(formatBytes(2621440), '2.5 MB');

const m3u8Parsed = parseM3u8Segments('#EXTM3U\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:5.0,\nseg0.ts\n#EXTINF:5.0,\n/abs/seg1.ts\n', 'https://cdn.test/v/index.m3u8');
assert.equal(m3u8Parsed.encrypted, false);
assert.deepEqual(m3u8Parsed.segments, [
  'https://cdn.test/v/init.mp4',
  'https://cdn.test/v/seg0.ts',
  'https://cdn.test/abs/seg1.ts'
]);
assert.equal(parseM3u8Segments('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="k.key"\nseg0.ts\n', 'https://cdn.test/').encrypted, true);

const verifiedVc = verifyVideoCacheItems([
  { cacheId: 'ok1', subjectId: 101, nameCn: 'A', epIdx: 0, epName: '第1集', localPath: '/userdisk/kazumi_cache/ok1.ts', status: 'done', bytesDone: 100 },
  { cacheId: 'gone', subjectId: 102, nameCn: 'B', epIdx: 0, epName: '第1集', localPath: '/userdisk/kazumi_cache/gone.ts', status: 'done', bytesDone: 100 },
  { cacheId: 'interrupted', subjectId: 103, nameCn: 'C', epIdx: 0, epName: '第1集', localPath: '/userdisk/kazumi_cache/c.ts', status: 'downloading', bytesDone: 50 }
], {
  fileInfo: (p) => (p.endsWith('ok1.ts') ? { exists: true, size: 123456 } : { exists: false, size: 0 })
});
assert.equal(verifiedVc.length, 2);
assert.equal(verifiedVc[0].bytesDone, 123456);
assert.equal(verifiedVc[1].status, 'error');
assert.ok(findCachedEpisode(verifiedVc, { id: 101 }, 0, '第1集'));

let dlDest = '';
const dlStart = await startEpisodeOfflineDownload({
  anime: { id: 400602, nameCn: '葬送的芙莉莲' },
  source: { label: 'AGE', rule: { name: 'AGE' }, src: '/detail/1' },
  epIdx: 0,
  epName: '第1集',
  epUrl: 'https://cdn.test/ep1.mp4',
  resolvedStream: { ok: true, url: 'https://cdn.test/ep1.mp4', userAgent: 'UA', referer: 'https://cdn.test/' },
  modOverride: {
    ensureDir: (d) => d === OFFLINE_CACHE_DIR,
    startDownload: (u, h, dest) => { dlDest = dest; return 7; },
    startSegDownload: () => -1
  }
});
assert.equal(dlStart.ok, true);
assert.equal(dlStart.jobId, 7);
assert.ok(dlDest.startsWith(OFFLINE_CACHE_DIR + '/') && dlDest.endsWith('.mp4'));
const singlePlan = await resolveDownloadPlan('https://cdn.test/ep1.mp4?token=1', {});
assert.equal(singlePlan.ok, true);
assert.equal(singlePlan.ext, '.mp4');

// 15. 媒体分片头检测（识别 PNG/JPG/HTML 伪装流，放行标准 TS/MP4）
assert.deepEqual(inspectMediaHeadHex('89504e470d0a1a0a0000000d49484452').valid, false);
assert.equal(inspectMediaHeadHex('89504e470d0a1a0a0000000d49484452').kind, 'png');
assert.equal(inspectMediaHeadHex('ffd8ffe000104a464946').kind, 'jpeg');
assert.equal(inspectMediaHeadHex('47494638396101000100').kind, 'gif');
assert.equal(inspectMediaHeadHex('3c21444f43545950452068746d6c3e').kind, 'text');
const tsPacket = ('47' + '00'.repeat(187)).repeat(3);
assert.equal(inspectMediaHeadHex(tsPacket).valid, true);
assert.equal(inspectMediaHeadHex(tsPacket).kind, 'ts');
assert.equal(inspectMediaHeadHex('000000186674797069736f6d').valid, true);
assert.equal(inspectMediaHeadHex('000000186674797069736f6d').kind, 'mp4');

// 16. 离线缓存 + 双指缩放移动 + 进度条换算（统一走内置 player 页）
assert.equal(isLocalPlayUrl('file:///userdisk/kazumi_cache/ep1.ts'), true);
assert.equal(isLocalPlayUrl('https://cdn.test/ep1.m3u8'), false);
assert.equal(isLocalPlayUrl('file:///userdisk/../etc/passwd'), false);

let offTarget = '';
let offOpts = null;
const offPlayRes = launchBuiltinPlayer('file:///userdisk/kazumi_cache/ep1.ts', '孤独摇滚！ · 第1集', {}, (target, opts) => {
  offTarget = target;
  offOpts = opts;
});
assert.equal(offPlayRes.ok, true);
assert.equal(offPlayRes.offline, true);
assert.equal(offTarget, 'player');
assert.equal(offOpts.url, 'file:///userdisk/kazumi_cache/ep1.ts');
assert.equal(offOpts.title, '孤独摇滚！ · 第1集');
assert.equal(launchBuiltinPlayer('javascript:alert(1)', 'bad', {}, () => {}).ok, false);

// 进度条比例 + 双指缩放移动纯函数
assert.equal(seekRatioFromValue({ detail: { value: 250 } }, SEEK_BAR_MAX), 0.25);
assert.equal(snapVideoScale(1.01, true), 1);
const zScale = pinchScaleFromPoints({ x: 100, y: 100 }, { x: 300, y: 100 }, 100, 1, true);
assert.equal(zScale, 2);
const zPan = pinchPanFromPoints({ x: 200, y: 100 }, { x: 240, y: 120 }, { x: 0, y: 0 }, 1, 2, { x: 480, y: 110 });
const zClamped = clampVideoPan(zPan.x, zPan.y, { full: true, scale: 2, viewportW: 960, viewportH: 220, fitW: 391, fitH: 220 });
assert.ok(Math.abs(zClamped.x) <= 480 && Math.abs(zClamped.y) <= 110);

const cachedForAnime = listCachedEpisodesForAnime([
  { cacheId: 'c2', subjectId: 999, nameCn: '孤独摇滚！', epIdx: 2, epName: '第3集', localPath: '/userdisk/kazumi_cache/c2.ts', status: 'done' },
  { cacheId: 'c1', subjectId: 999, nameCn: '孤独摇滚！', epIdx: 0, epName: '第1集', localPath: '/userdisk/kazumi_cache/c1.ts', status: 'done' },
  { cacheId: 'c3', subjectId: 999, nameCn: '孤独摇滚！', epIdx: 1, epName: '第2集', localPath: '/userdisk/kazumi_cache/c3.ts', status: 'error' },
  { cacheId: 'o1', subjectId: 888, nameCn: '其他番', epIdx: 0, epName: '第1集', localPath: '/userdisk/kazumi_cache/o1.ts', status: 'done' }
], { id: 999, nameCn: '孤独摇滚！' });
assert.deepEqual(cachedForAnime.map((x) => x.cacheId), ['c1', 'c2']);

const appJson = JSON.parse(fs.readFileSync(path.join(repoRoot, 'src/app.json'), 'utf8'));
assert.equal(appJson.pages.player, 'pages/player/index.js');
const playerVuePath = path.join(repoRoot, 'src/pages/player/index.vue');
assert.equal(fs.existsSync(playerVuePath), true);
const playerVueText = fs.readFileSync(playerVuePath, 'utf8');
assert.ok(playerVueText.includes('BAR_AUTO_HIDE_MS = 5000'));
assert.ok(playerVueText.includes('sys_pause.png') && playerVueText.includes('sys_play.png') && playerVueText.includes('sys_replay.png'));
assert.ok(playerVueText.includes('sys_back.png') && playerVueText.includes('sys_ctrl_mask.png'));
assert.ok(playerVueText.includes('this._tapTimer'));
assert.ok(playerVueText.includes('return this.screenH;') && playerVueText.includes('bp-title') && playerVueText.includes('bp-rate-panel'));
assert.ok(playerVueText.indexOf("closePageByName('player')") < playerVueText.indexOf("navTo('index')"));

// 17. 封面本地缓存 + 剧集列表缓存
const covUrl = 'https://wsrv.nl/?url=lain.bgm.tv/pic/cover/m/a.jpg&w=360&output=jpg';
const covPath = coverPathForUrl(covUrl);
assert.ok(covPath.startsWith(COVER_CACHE_DIR + '/') && covPath.endsWith('.jpg'));
const covStore = verifyCoverCache({
  version: 1,
  items: {
    [covUrl]: { path: covPath, size: 20480, at: 1000 },
    'https://bad.test/missing.jpg': { path: COVER_CACHE_DIR + '/missing.jpg', size: 1024, at: 900 }
  }
}, {
  fileInfo: (p) => (p === covPath ? { exists: true, size: 20480 } : { exists: false, size: 0 })
});
assert.equal(resolveCoverSrc(covStore, covUrl), 'file://' + covPath);
assert.equal(resolveCoverSrc(covStore, 'https://other.test/b.jpg'), 'https://other.test/b.jpg');
assert.equal(getCoverCacheStats(covStore).count, 1);
const prunedCov = pruneCoverCache(covStore, null, 20, [covUrl]);
assert.equal(getCoverCacheStats(prunedCov).count, 1);

const scWithRoads = pushAnimeStreamCache([], {
  subjectId: 400602,
  nameCn: '葬送的芙莉莲',
  sources: [{
    ruleName: 'AGE',
    src: '/detail/1',
    available: true,
    chaptersAt: 123456,
    roads: [{ name: '线路1', episodes: [{ name: '第01集', url: 'https://age.test/1' }] }]
  }]
}, []);
assert.equal(scWithRoads.length, 1);
assert.equal(scWithRoads[0].sources[0].chaptersAt, 123456);
assert.equal(scWithRoads[0].sources[0].roads[0].episodes[0].name, '第01集');

// 18. 回归测试：hardwareModel/boardModel 识别多机型 & 孤儿 .tmp 文件清理
{
  const p5Hw = buildProfile({ env: { width: 960, height: 266, model: '' }, hardwareModel: 'P5', boardModel: 'linux,dummy-virt' });
  assert.equal(p5Hw.name, 'p5');
  assert.equal(p5Hw.planeId, -1);
  assert.equal(p5Hw.barOverlay, true);

  const x7Hw = buildProfile({ env: { width: 960, height: 266, model: '' }, hardwareModel: 'X7', boardModel: 'Orange-3562' });
  assert.equal(x7Hw.name, 'x7');
  assert.equal(x7Hw.planeId, -1);
  assert.equal(x7Hw.swScale, 2);
  assert.equal(x7Hw.barOverlay, true);

  const x7pHw = buildProfile({ env: { width: 936, height: 280, model: '' }, hardwareModel: 'X7 Pro', boardModel: 'YDPY02' });
  assert.equal(x7pHw.name, 'x7p');
  assert.equal(x7pHw.logical.width, 936);
  assert.equal(x7pHw.logical.height, 280);
  assert.equal(x7pHw.planeId, -1);
  assert.equal(x7pHw.swScale, 2);
  assert.equal(x7pHw.panelXOffset, 0);

  const removedFiles = [];
  const tmpMod = {
    listDir: () => ['keep.mp4', 'active.mp4.tmp', 'orphan1.mp4.tmp', 'orphan2.ts.TMP', 'notes.txt'],
    removeFile: (p) => { removedFiles.push(p); return true; }
  };
  const removedCount = cleanupOrphanTmpFiles(tmpMod, [{ localPath: OFFLINE_CACHE_DIR + '/active.mp4' }]);
  assert.equal(removedCount, 2);
  assert.deepEqual(removedFiles, [
    OFFLINE_CACHE_DIR + '/orphan1.mp4.tmp',
    OFFLINE_CACHE_DIR + '/orphan2.ts.TMP'
  ]);
}

console.log('ALL KAZUMILITE TESTS PASSED (4 devices + frosted UI + system player + BT route + per-anime speedtest + collects + caches)');
