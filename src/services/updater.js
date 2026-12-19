// 检查更新（GitHub 56dz/KazumiLite-Pen + 下载镜像兜底）
import { httpGetJson } from './net.js';

export const APP_VERSION = '1.1.3';
export const REPO = '56dz/KazumiLite-Pen';
export const REPO_URL = 'https://github.com/' + REPO;
export const API_LATEST = 'https://api.github.com/repos/' + REPO + '/releases/latest';
export const MIRROR_PREFIX = 'https://v4.gh-proxy.org/';

export function parseVer(s) {
  if (typeof s !== 'string') return null;
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(s.trim());
  if (!m) return null;
  return [parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10)];
}

export function isNewerVersion(remoteTag, localVer) {
  const a = parseVer(remoteTag);
  const b = parseVer(localVer);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

export async function checkUpdate() {
  try {
    const r = await httpGetJson(API_LATEST, {
      headers: { 'User-Agent': 'KazumiLite-Pen-Updater', Accept: 'application/vnd.github+json' },
      timeout: 10000
    });
    if (!(r.statusCode >= 200 && r.statusCode < 300) || !r.data) {
      return { ok: false, message: '检查更新失败 HTTP ' + r.statusCode };
    }
    const tag = String(r.data.tag_name || '');
    const assets = Array.isArray(r.data.assets) ? r.data.assets : [];
    let amrUrl = '';
    for (let i = 0; i < assets.length; i++) {
      const a = assets[i];
      if (a && typeof a.name === 'string' && /\.amr$/i.test(a.name)) {
        amrUrl = a.browser_download_url || '';
        break;
      }
    }
    const hasNew = isNewerVersion(tag, APP_VERSION);
    return {
      ok: true,
      tag: tag,
      hasNew: hasNew,
      hasUpdate: hasNew,
      body: String(r.data.body || ''),
      amrUrl: amrUrl,
      downloadUrl: amrUrl,
      htmlUrl: String(r.data.html_url || REPO_URL)
    };
  } catch (e) {
    return { ok: false, message: (e && e.message) || '检查更新异常' };
  }
}

export async function installLocalAmr(path) {
  if (!path || typeof path !== 'string') {
    return { ok: false, message: '安装包路径为空' };
  }
  const f = typeof $falcon !== 'undefined' ? $falcon : null;
  const pm = f && f.jsapi && f.jsapi.pm;
  if (pm && typeof pm.installPackage === 'function') {
    try {
      const raw = await pm.installPackage({ path: path });
      return { ok: true, raw: raw };
    } catch (e) {
      return { ok: false, message: (e && e.message) || '系统安装接口调用失败' };
    }
  }
  return { ok: false, message: '已切换为纯系统播放器，请从 GitHub Release 手动安装 .amr 更新包' };
}
