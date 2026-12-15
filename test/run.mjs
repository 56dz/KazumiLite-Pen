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
  sortSourcesByQuality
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
  parseM3u8Segments, findCachedEpisode, verifyVideoCacheItems,
  startEpisodeOfflineDownload
} from '../src/services/kazumi/offline_cache.js';
import {
  SYSTEM_VIDEO_PLAYER_APPID,
  isSafeInput,
  getConnectedBluetoothMac,
  syncSystemPlayerAudioRoute,
  launchSystemPlayer,
  playWithSystemPlayer
} from '../src/services/player.js';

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

// 2. 移除内置播放器 -> 纯系统播放器调用（参照 BiliNext）
assert.equal(SYSTEM_VIDEO_PLAYER_APPID, '8001661999525016');
assert.equal(isSafeInput('https://cdn.example.com/ep1.m3u8?token=abc'), true);
assert.equal(isSafeInput('javascript:alert(1)'), false);
assert.equal(isSafeInput('https://a.com/1.mp4\nrm -rf /'), false);

let audioCall = null;
const mockVideoRef = { setAudioDeviceType(t, m) { audioCall = { t, m }; } };
const aSpk = await syncSystemPlayerAudioRoute(mockVideoRef, { getMacFn: async () => '' });
assert.equal(aSpk.ok, true);
assert.equal(aSpk.type, 0);
assert.deepEqual(audioCall, { t: 0, m: '' });

const aBt = await syncSystemPlayerAudioRoute(mockVideoRef, { getMacFn: async () => 'AA:BB:CC:DD:EE:FF' });
assert.equal(aBt.ok, true);
assert.equal(aBt.type, 4);
assert.deepEqual(audioCall, { t: 4, m: 'AA:BB:CC:DD:EE:FF' });

// 2.1 原生 httpjson.btStatus() 蓝牙耳机 MAC 探测（参照 BiliNext）
const macFromBtStatus = await getConnectedBluetoothMac({
  btStatus: async () => ({
    ok: true,
    connected: true,
    pcm: 'bluealsa:DEV=12:34:56:78:9A:BC,PROFILE=a2dp',
    mac: '12:34:56:78:9A:BC'
  })
});
assert.equal(macFromBtStatus, '12:34:56:78:9A:BC');
const macDisconnected = await getConnectedBluetoothMac({
  btStatus: async () => ({ ok: true, connected: false, pcm: '', mac: '' })
});
assert.equal(macDisconnected, '');

let navTarget = '';
let navOpts = null;
const playRes = await playWithSystemPlayer('https://cdn.test/video.m3u8', '葬送的芙莉莲 · 第1集', {
  videoRef: mockVideoRef,
  getMacFn: async () => '11:22:33:44:55:66',
  navFn: (target, opts) => { navTarget = target; navOpts = opts; }
});
assert.equal(playRes.ok, true);
assert.equal(navTarget, 'falcon://8001661999525016/index');
assert.equal(navOpts.url, 'https://cdn.test/video.m3u8');
assert.equal(navOpts.title, '葬送的芙莉莲 · 第1集');
assert.equal(playRes.audio.type, 4);

// 确认内置播放器 .so 已清除，多机型 libjsapi_httpjson.so 完整存在
const repoRoot = fileURLToPath(new URL('..', import.meta.url));
assert.equal(fs.existsSync(path.join(repoRoot, 'libs/libjsapi_player.so')), false);
assert.equal(fs.existsSync(path.join(repoRoot, 'libs/libjsapi_player2.so')), false);
for (const sub of ['', 'arm64', 'arm64-y01', 'arm64-y01_1', 'arm64-y02', 'arm64-y02_1']) {
  const p = sub ? path.join(repoRoot, 'libs', sub, 'libjsapi_httpjson.so') : path.join(repoRoot, 'libs/libjsapi_httpjson.so');
  assert.equal(fs.existsSync(p), true, 'missing ' + p);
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

console.log('ALL KAZUMILITE TESTS PASSED (4 devices + frosted UI + system player + BT route + per-anime speedtest + collects + caches)');
