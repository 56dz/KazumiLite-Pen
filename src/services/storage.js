// 存储 adapter（X6 Pro 真机实测：getStorage({key}) / setStorage({key, data}) 对象形态 + 写串行化）
const MEMORY = {};

export const KEYS = {
  settings: 'kazumi_settings',
  rules: 'kazumi_rules',
  ruleProbeDone: 'kazumi_rule_probe_done_v2',
  collects: 'kazumi_collects',
  history: 'kazumi_history',
  animeStreamCache: 'kazumi_anime_stream_cache',
  dataCache: 'kazumi_data_cache',
  coverCache: 'kazumi_cover_cache',
  videoCache: 'kazumi_video_cache',
  searchHistory: 'kazumi_search_history',
  update: 'kazumi_update'
};

function getSetPair(key) {
  const f = typeof $falcon !== 'undefined' ? $falcon : null;
  const s = f && f.jsapi && f.jsapi.storage;
  if (!s) return null;
  if (typeof s.getStorage === 'function' && typeof s.setStorage === 'function') {
    return {
      get: () => s.getStorage({ key: key }),
      set: (v) => s.setStorage({ key: key, data: v })
    };
  }
  return null;
}

export function normalizeStoredValue(result) {
  if (result == null) return '';
  if (typeof result === 'object') {
    if (typeof result.data === 'string') return result.data;
    if (typeof result.value === 'string') return result.value;
    return '';
  }
  return typeof result === 'string' ? result : '';
}

function withTimeout(p, ms) {
  let timer = 0;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve({ __timeout: true }), ms);
  });
  return Promise.race([p, timeout]).then((r) => {
    clearTimeout(timer);
    return r;
  });
}

async function rawGet(key) {
  const pair = getSetPair(key);
  if (!pair) return typeof MEMORY[key] === 'string' ? MEMORY[key] : '';
  try {
    const r = await withTimeout(pair.get(), 5000);
    if (r && r.__timeout) {
      logWarn('[storage] get 超时: ' + key);
      return typeof MEMORY[key] === 'string' ? MEMORY[key] : '';
    }
    const v = normalizeStoredValue(r);
    if (v) {
      MEMORY[key] = v;
      return v;
    }
    return typeof MEMORY[key] === 'string' ? MEMORY[key] : '';
  } catch (e) {
    return typeof MEMORY[key] === 'string' ? MEMORY[key] : '';
  }
}

let writeChain = Promise.resolve();

function rawSet(key, value) {
  const run = async () => {
    MEMORY[key] = value;
    const pair = getSetPair(key);
    if (!pair) return;
    try {
      await withTimeout(pair.set(value), 3000);
    } catch (e) {
      logWarn('[storage] set 异常: ' + (e && e.message));
    }
  };
  writeChain = writeChain.then(run, run);
  return writeChain;
}

export function logWarn(msg) {
  try {
    console.warn(msg);
  } catch (e) {
    /* 忽略 */
  }
}

export async function getJson(key, fallback) {
  const raw = await rawGet(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch (e) {
    logWarn('[storage] JSON 损坏: ' + key);
    return fallback;
  }
}

export function setJson(key, obj) {
  return rawSet(key, JSON.stringify(obj));
}

export async function getString(key, fallback) {
  const raw = await rawGet(key);
  return raw || fallback;
}

export function setString(key, value) {
  return rawSet(key, String(value == null ? '' : value));
}
