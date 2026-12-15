// Bangumi API & 镜像适配（参照 Predidit/Kazumi lib/request/apis/bangumi_api.dart + bangumi_image_url_rewriter.dart）
import { httpGetJson, httpPostJson, formatFriendlyNetError } from '../net.js';
import { logWarn } from '../storage.js';

export const BANGUMI_MIRROR = 'https://api.kazumi.fyi';
export const BANGUMI_API = 'https://api.bgm.tv';
export const BANGUMI_NEXT = 'https://next.bgm.tv';

export const KAZUMI_UA = 'Predidit/Kazumi/1.9.0 (X6Pro; https://github.com/56dz/KazumiLite-Pen)';

export const WEEKDAYS = [
  { id: 1, label: '周一', short: '一' },
  { id: 2, label: '周二', short: '二' },
  { id: 3, label: '周三', short: '三' },
  { id: 4, label: '周四', short: '四' },
  { id: 5, label: '周五', short: '五' },
  { id: 6, label: '周六', short: '六' },
  { id: 7, label: '周日', short: '日' }
];

export const POPULAR_TAGS = [
  { id: '', label: '全部' },
  { id: '日本', label: '日番' },
  { id: '搞笑', label: '搞笑' },
  { id: '奇幻', label: '奇幻' },
  { id: '日常', label: '日常' },
  { id: '恋爱', label: '恋爱' },
  { id: '校园', label: '校园' },
  { id: '战斗', label: '战斗' },
  { id: '治愈', label: '治愈' },
  { id: '科幻', label: '科幻' },
  { id: '百合', label: '百合' },
  { id: '悬疑', label: '悬疑' }
];

export function todayWeekday() {
  const d = new Date().getDay(); // 0=Sun..6=Sat
  return d === 0 ? 7 : d;
}

// 计算季度时间范围（参考 Kazumi lib/utils/anime_season.dart）
// offset = 0 为当前季，-1 为上一季，以此类推
export function seasonRange(offset, nowDate) {
  const now = nowDate ? new Date(nowDate) : new Date();
  let year = now.getFullYear();
  let q = Math.floor(now.getMonth() / 3); // 0=1月, 1=4月, 2=7月, 3=10月
  q += Math.round(Number(offset) || 0);
  while (q < 0) { q += 4; year -= 1; }
  while (q > 3) { q -= 4; year += 1; }
  const startMonth = q * 3 + 1;
  let endYear = year;
  let endMonth = startMonth + 3;
  if (endMonth > 12) { endMonth -= 12; endYear += 1; }
  const p2 = (n) => (n < 10 ? '0' + n : String(n));
  return {
    year: year,
    month: startMonth,
    label: year + '年' + startMonth + '月',
    start: year + '-' + p2(startMonth) + '-01',
    end: endYear + '-' + p2(endMonth) + '-01'
  };
}

// 封面图地址归一：镜像模式走 wsrv.nl 并强制 jpg（Falcon WXImage 不支持 WebP）
export function normalizeCoverUrl(url, imageAccel) {
  if (typeof url !== 'string') return '';
  const u = url.trim();
  if (!u) return '';
  if (imageAccel === 'direct') return u;
  const m = /^https?:\/\/([^/]+)(\/[^?#]*)?([?#].*)?$/i.exec(u);
  if (!m) return u;
  const host = m[1].toLowerCase();
  const path = m[2] || '';
  const query = m[3] || '';
  if (host === 'lain.bgm.tv' || (host === 'api.bgm.tv' && /^\/v0\/(?:subjects|characters|persons)\/\d+\/image$/.test(path))) {
    const q = query.replace(/type=large/i, 'type=medium');
    const src = host + path + q;
    return 'https://wsrv.nl/?url=' + encodeURIComponent(src) + '&w=360&output=jpg';
  }
  return u;
}

export function normalizeBangumiSubject(raw, imageAccel) {
  if (!raw || typeof raw !== 'object') return null;
  const subj = raw.subject && typeof raw.subject === 'object' ? raw.subject : raw;
  const id = Number(subj.id) || 0;
  if (!(id > 0)) return null;
  const imgs = subj.images && typeof subj.images === 'object' ? subj.images : {};
  const rawCover = imgs.common || imgs.medium || imgs.grid || imgs.large || '';
  const name = String(subj.name || '').trim();
  const nameCn = String(subj.nameCN || subj.name_cn || '').trim() || name;
  const rating = subj.rating && typeof subj.rating === 'object' ? subj.rating : {};
  const score = Number(rating.score) || 0;
  const rank = Number(rating.rank) || 0;
  const votes = Number(rating.total) || Number(subj.votes) || 0;
  const tagsRaw = Array.isArray(subj.tags) ? subj.tags : [];
  const tags = [];
  for (let i = 0; i < tagsRaw.length && tags.length < 8; i++) {
    const t = tagsRaw[i];
    if (typeof t === 'string' && t) tags.push(t);
    else if (t && typeof t.name === 'string' && t.name) tags.push(t.name);
  }
  const metaTags = Array.isArray(subj.metaTags) ? subj.metaTags : [];
  for (let i = 0; i < metaTags.length && tags.length < 8; i++) {
    if (typeof metaTags[i] === 'string' && tags.indexOf(metaTags[i]) < 0) tags.push(metaTags[i]);
  }
  const infoStr = String(subj.info || '');
  const airDate = String(subj.date || (subj.airtime && subj.airtime.date) || '');
  // 尝试从 info 提取别名供规则匹配用
  const aliases = [];
  const aliasMatch = /\|别名=\{\s*([\s\S]*?)\}/m.exec(infoStr);
  if (aliasMatch) {
    const lines = aliasMatch[1].split(/[\r\n]+/);
    for (let i = 0; i < lines.length; i++) {
      const m = /\[([^\]]+)\]/.exec(lines[i]);
      if (m && m[1] && m[1].trim()) aliases.push(m[1].trim());
    }
  }
  return {
    id: id,
    name: name,
    nameCn: nameCn,
    cover: normalizeCoverUrl(rawCover, imageAccel),
    rawCover: rawCover,
    summary: String(subj.summary || '').trim(),
    score: score ? Math.round(score * 10) / 10 : 0,
    rank: rank,
    votes: votes,
    airDate: airDate,
    info: infoStr,
    tags: tags,
    aliases: aliases
  };
}

function bgmHeaders() {
  return {
    'User-Agent': KAZUMI_UA,
    Accept: 'application/json'
  };
}

function parseCalendarPayload(data, imageAccel) {
  const days = [[], [], [], [], [], [], []];
  if (!data || typeof data !== 'object') return days;
  if (Array.isArray(data)) {
    // /calendar 返回 [{ weekday: { id: 1 }, items: [...] }]
    for (let i = 0; i < data.length; i++) {
      const entry = data[i];
      const wid = entry && entry.weekday && Number(entry.weekday.id);
      if (!(wid >= 1 && wid <= 7)) continue;
      const list = Array.isArray(entry.items) ? entry.items : [];
      for (let j = 0; j < list.length; j++) {
        const item = normalizeBangumiSubject(list[j], imageAccel);
        if (item) days[wid - 1].push(item);
      }
    }
    return days;
  }
  for (let d = 1; d <= 7; d++) {
    const arr = Array.isArray(data[String(d)]) ? data[String(d)] : [];
    for (let j = 0; j < arr.length; j++) {
      const item = normalizeBangumiSubject(arr[j], imageAccel);
      if (item) days[d - 1].push(item);
    }
  }
  return days;
}

export async function fetchCalendar(opts) {
  const o = opts || {};
  const accel = o.bangumiAccel || 'mirror';
  const imgAccel = o.imageAccel || 'mirror';
  const range = o.season || seasonRange(0);

  const tryMirror = async () => {
    try {
      const url = BANGUMI_MIRROR + '/kazumi/v1/calendar/season?start=' +
        encodeURIComponent(range.start) + '&end=' + encodeURIComponent(range.end);
      const r = await httpGetJson(url, { headers: bgmHeaders(), timeout: 15000, retries: 1 });
      if (r.statusCode >= 200 && r.statusCode < 300 && r.data && typeof r.data === 'object') {
        return { ok: true, days: parseCalendarPayload(r.data, imgAccel), source: 'mirror' };
      }
      return { ok: false, message: 'HTTP ' + r.statusCode };
    } catch (e) {
      logWarn('[bangumi] fetchCalendar mirror error: ' + (e && e.message));
      return { ok: false, message: formatFriendlyNetError(e, '镜像时间表请求超时') };
    }
  };

  const tryDirect = async () => {
    try {
      const url = BANGUMI_NEXT + '/p1/calendar';
      const r = await httpGetJson(url, { headers: bgmHeaders(), timeout: 10000, retries: 0 });
      if (r.statusCode >= 200 && r.statusCode < 300 && r.data && typeof r.data === 'object') {
        return { ok: true, days: parseCalendarPayload(r.data, imgAccel), source: 'direct' };
      }
      return { ok: false, message: 'HTTP ' + r.statusCode };
    } catch (e) {
      logWarn('[bangumi] fetchCalendar direct error: ' + (e && e.message));
      return { ok: false, message: formatFriendlyNetError(e, '直连时间表请求超时') };
    }
  };

  try {
    let lastMsg = '';
    if (accel === 'direct') {
      const d = await tryDirect();
      if (d.ok) return d;
      lastMsg = d.message || lastMsg;
    }
    const m = await tryMirror();
    if (m.ok) return m;
    lastMsg = m.message || lastMsg;
    if (accel !== 'direct') {
      const d = await tryDirect();
      if (d.ok) return d;
      if (!lastMsg) lastMsg = d.message || '';
    }
    return { ok: false, days: [[], [], [], [], [], [], []], message: lastMsg || '时间表获取失败' };
  } catch (e) {
    logWarn('[bangumi] fetchCalendar error: ' + (e && e.message));
    return { ok: false, days: [[], [], [], [], [], [], []], message: formatFriendlyNetError(e, '时间表请求异常') };
  }
}

export async function fetchPopular(opts) {
  const o = opts || {};
  const tag = String(o.tag || '').trim();
  const limit = Math.max(1, Math.min(40, Number(o.limit) || 20));
  const offset = Math.max(0, Number(o.offset) || 0);
  const imgAccel = o.imageAccel || 'mirror';

  const qs = [];
  if (tag) qs.push('tag=' + encodeURIComponent(tag));
  qs.push('limit=' + limit);
  qs.push('offset=' + offset);
  const url = BANGUMI_MIRROR + '/kazumi/v1/popular/subjects?' + qs.join('&');
  try {
    const r = await httpGetJson(url, { headers: bgmHeaders(), timeout: 15000, retries: 1 });
    if (!(r.statusCode >= 200 && r.statusCode < 300) || !r.data) {
      return { ok: false, items: [], message: 'HTTP ' + r.statusCode };
    }
    const rawList = Array.isArray(r.data) ? r.data : (Array.isArray(r.data.data) ? r.data.data : []);
    const items = [];
    for (let i = 0; i < rawList.length; i++) {
      const it = normalizeBangumiSubject(rawList[i], imgAccel);
      if (it) items.push(it);
    }
    return { ok: true, items: items, noMore: rawList.length < limit };
  } catch (e) {
    logWarn('[bangumi] fetchPopular error: ' + (e && e.message));
    return { ok: false, items: [], message: formatFriendlyNetError(e, '推荐番剧请求异常') };
  }
}

export async function fetchSubjectDetail(id, opts) {
  const sid = Number(id) || 0;
  if (!(sid > 0)) return { ok: false, item: null, message: '番剧 ID 无效' };
  const o = opts || {};
  const imgAccel = o.imageAccel || 'mirror';
  const base = o.bangumiAccel === 'direct' ? BANGUMI_NEXT : BANGUMI_MIRROR;
  try {
    const r = await httpGetJson(base + '/p1/subjects/' + sid, { headers: bgmHeaders(), timeout: 10000 });
    if (r.statusCode >= 200 && r.statusCode < 300 && r.data) {
      const item = normalizeBangumiSubject(r.data, imgAccel);
      if (item) return { ok: true, item: item };
    }
    return { ok: false, item: null, message: 'HTTP ' + r.statusCode };
  } catch (e) {
    return { ok: false, item: null, message: (e && e.message) || '详情请求异常' };
  }
}

export async function fetchSubjectEpisodes(id, opts) {
  const sid = Number(id) || 0;
  if (!(sid > 0)) return { ok: false, episodes: [] };
  const o = opts || {};
  const base = o.bangumiAccel === 'direct' ? BANGUMI_API : BANGUMI_MIRROR;
  try {
    const url = base + '/v0/episodes?subject_id=' + sid + '&limit=100&offset=0';
    const r = await httpGetJson(url, { headers: bgmHeaders(), timeout: 10000 });
    if (!(r.statusCode >= 200 && r.statusCode < 300) || !r.data) {
      return { ok: false, episodes: [] };
    }
    const arr = Array.isArray(r.data.data) ? r.data.data : [];
    const episodes = [];
    for (let i = 0; i < arr.length; i++) {
      const ep = arr[i];
      if (!ep) continue;
      episodes.push({
        id: Number(ep.id) || 0,
        type: Number(ep.type) || 0, // 0=正片
        sort: Number(ep.sort) || (i + 1),
        ep: Number(ep.ep) || Number(ep.sort) || (i + 1),
        name: String(ep.name || '').trim(),
        nameCn: String(ep.name_cn || '').trim() || String(ep.name || '').trim(),
        airdate: String(ep.airdate || ''),
        duration: String(ep.duration || '')
      });
    }
    return { ok: true, episodes: episodes };
  } catch (e) {
    return { ok: false, episodes: [] };
  }
}

// Bangumi 搜索：直连 api.bgm.tv（仅直连可达环境生效）；若超时则调用 popular 接口按关键词过滤兜底
export async function searchBangumi(keyword, opts) {
  const kw = String(keyword || '').trim();
  if (!kw) return { ok: false, items: [], message: '关键词为空' };
  const o = opts || {};
  const imgAccel = o.imageAccel || 'mirror';

  if (o.bangumiAccel === 'direct') {
    try {
      const r = await httpPostJson(
        BANGUMI_API + '/v0/search/subjects?limit=20&offset=0',
        {
          keyword: kw,
          sort: 'heat',
          filter: { type: [2], nsfw: false }
        },
        { headers: bgmHeaders(), timeout: 8000 }
      );
      if (r.statusCode >= 200 && r.statusCode < 300 && r.data && Array.isArray(r.data.data)) {
        const items = [];
        for (let i = 0; i < r.data.data.length; i++) {
          const it = normalizeBangumiSubject(r.data.data[i], imgAccel);
          if (it) items.push(it);
        }
        return { ok: true, items: items, source: 'bgm' };
      }
    } catch (e) {
      /* 回退 */
    }
  }

  // 兜底：若用户搜的是常见标签或从镜像热门池子匹配标题
  const pop = await fetchPopular({ tag: kw.length <= 4 ? kw : '', limit: 40, offset: 0, imageAccel: imgAccel });
  if (pop.ok && pop.items.length) {
    const low = kw.toLowerCase();
    const matched = pop.items.filter((it) =>
      it.nameCn.toLowerCase().indexOf(low) >= 0 ||
      it.name.toLowerCase().indexOf(low) >= 0 ||
      it.tags.some((t) => t.toLowerCase().indexOf(low) >= 0)
    );
    return { ok: true, items: matched.length ? matched : (kw.length <= 4 ? pop.items : []), source: 'mirror' };
  }
  return { ok: false, items: [], message: '当前网络直连 api.bgm.tv 不可达，请使用规则聚合搜索' };
}
