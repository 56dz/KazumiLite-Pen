import assert from 'node:assert/strict';
import { buildTheme, THEME_COLORS, THEME_MODES } from '../src/services/kazumi/theme.js';
import { normalizeCoverUrl, seasonRange, normalizeBangumiSubject } from '../src/services/kazumi/bangumi.js';
import { evalJsonFirst, evalXPathNodes, parseHtmlTree, nodeText, resolveUrl, extractMediaFromHtml, normalizeRule } from '../src/services/kazumi/rules.js';
import { parseDanmakuXml, parseDanmakuJson, buildFeedText, dmModeToInt } from '../src/services/kazumi/danmaku.js';
import { upsertCollect, pushHistory, pushSearchHistory, normalizeSettings } from '../src/services/kazumi/library.js';
import { buildLayout, layoutStyles } from '../src/services/layout.js';

// 1. Theme
assert.ok(THEME_COLORS.length >= 4);
assert.equal(THEME_MODES.length, 3);
const thDark = buildTheme('green', 'dark');
const thOled = buildTheme('green', 'oled');
const thLight = buildTheme('teal', 'light');
assert.equal(thOled.bg, '#000000');
assert.equal(thLight.isLight, true);
assert.ok(thDark.s.page.backgroundColor);

// 2. Bangumi
const covMirror = normalizeCoverUrl('https://lain.bgm.tv/pic/cover/c/11/22/123.jpg', 'mirror');
assert.ok(covMirror.includes('wsrv.nl') && covMirror.includes('output=jpg'));
assert.equal(normalizeCoverUrl('https://lain.bgm.tv/a.jpg', 'direct'), 'https://lain.bgm.tv/a.jpg');
const sr = seasonRange(0, '2026-12-02');
assert.equal(sr.start, '2026-10-01');
assert.equal(sr.end, '2027-01-01');
const subj = normalizeBangumiSubject({ id: 42, name: 'Test', name_cn: '测试番', rating: { score: 8.45 } }, 'mirror');
assert.equal(subj.id, 42);
assert.equal(subj.nameCn, '测试番');
assert.equal(subj.score, 8.5);

// 3. Rules
assert.equal(resolveUrl('https://a.com/x/y', '/v/1'), 'https://a.com/v/1');
assert.equal(resolveUrl('https://www.agedm.io/', 'http://www.agedm.io/detail/1'), 'https://www.agedm.io/detail/1');
assert.equal(normalizeRule({ name: 'old', deprecated: true }), null);
assert.equal(evalJsonFirst({ data: { list: [{ url: 'https://v.mp4' }] } }, '$.data.list[0].url'), 'https://v.mp4');
const nodes = evalXPathNodes(parseHtmlTree('<div class="item"><a href="/ep/1">第1集</a></div>'), '//div[@class="item"]/a');
assert.equal(nodes.length, 1);
assert.equal(nodeText(nodes[0]), '第1集');
const media = extractMediaFromHtml('<video src="https://cdn.example.com/1.m3u8"></video>', 'https://cdn.example.com/');
assert.equal(media.url, 'https://cdn.example.com/1.m3u8');

// 4. Danmaku
const xmlList = parseDanmakuXml('<i><d p="12.5,1,25,16711680,0">前方高能</d></i>');
assert.equal(xmlList.length, 1);
assert.equal(xmlList[0].progress, 12500);
assert.equal(xmlList[0].color, 16711680);
const jsonList = parseDanmakuJson({ comments: [{ p: '3.2,5,65280', m: '顶部弹幕', cid: 9 }] });
assert.equal(jsonList.length, 1);
assert.equal(jsonList[0].mode, 5);
assert.ok(buildFeedText(xmlList).includes('|12500|1|16711680|25|前方高能'));
assert.equal(dmModeToInt('quarter'), 3);

// 5. Library & Layout
const cols = upsertCollect([], { id: 1, name: 'A' }, 'watching');
assert.equal(cols.length, 1);
assert.equal(upsertCollect(cols, { id: 1 }, 'none').length, 0);
assert.equal(pushHistory([], { key: 'k1', name: 'A', epName: '1' }).length, 1);
assert.deepEqual(pushSearchHistory(['a', 'b'], 'a'), ['a', 'b']);
assert.equal(normalizeSettings({ themeMode: 'oled' }).themeMode, 'oled');
const L = layoutStyles(buildLayout(960, 266));
assert.equal(L.num.width, 960);
assert.equal(L.num.height, 266);

console.log('ALL KAZUMILITE TESTS PASSED');
