// 系统输入法会话（复用 PenBili 已验证的 global.startTextEdit 双通道监听 + 延迟关闭）
import globalModule from 'global';

function inLog(msg) {
  try {
    console.warn('[input] ' + msg);
  } catch (e) {
    /* 忽略 */
  }
}

function isIdLike(s) {
  return typeof s === 'string' && (/^[0-9a-f]{32}$/i.test(s) || /^[0-9a-f-]{36}$/i.test(s));
}

export function normalizeTextEditValue(v) {
  if (typeof v === 'string') return v;
  if (v && typeof v === 'object') {
    if (typeof v.value === 'string') return v.value;
    if (typeof v.text === 'string') return v.text;
  }
  return '';
}

export class InputSession {
  constructor() {
    this.manager = null;
    this.uuid = '';
    this.moduleHandler = null;
    this.busHandler = null;
    this.busToken = 0;
    this.pending = null;
    this.watchdog = 0;
  }

  _ensureManager() {
    if (!this.manager) {
      this.manager = new globalModule.Global();
    }
    return this.manager;
  }

  _resolvePending(result) {
    const p = this.pending;
    this.pending = null;
    if (this.watchdog) {
      clearTimeout(this.watchdog);
      this.watchdog = 0;
    }
    if (p) p.resolve(result);
  }

  _subscribe(m) {
    if (!this.moduleHandler) {
      const self = this;
      this.moduleHandler = function () {
        self._onFinished(Array.prototype.slice.call(arguments), 'module');
      };
      try {
        m.textEditFinished.on(this.moduleHandler);
      } catch (e) {
        this.moduleHandler = null;
      }
    }
    if (!this.busHandler) {
      const self = this;
      this.busHandler = function () {
        self._onFinished(Array.prototype.slice.call(arguments), 'bus');
      };
      try {
        this.busToken = $falcon.on('textEditFinished', this.busHandler);
      } catch (e) {
        this.busHandler = null;
      }
    }
  }

  _onFinished(args, source) {
    if (!this.pending) return;
    const items = Array.isArray(args) ? args : [args];
    const acc = { uuid: '', confirmed: false, canceled: false, text: '' };
    for (let i = 0; i < items.length; i++) this._absorb(items[i], acc, 0);
    inLog('textEditFinished(' + source + ') confirmed=' + acc.confirmed + ' textLen=' + acc.text.length);
    if (this.uuid && acc.uuid && String(acc.uuid) !== String(this.uuid)) return;
    let text = acc.text;
    if (!text) text = this._probeText(acc.uuid || this.uuid);
    if (!acc.confirmed && !acc.canceled && text) acc.confirmed = true;
    const cur = this.uuid;
    this.uuid = '';
    this._resolvePending({ confirmed: acc.confirmed && !acc.canceled, text: acc.confirmed && !acc.canceled ? text : '' });
    this._deferClose(acc.uuid || cur);
  }

  _absorb(item, acc, depth) {
    if (depth > 3 || item === undefined || item === null) return;
    if (typeof item === 'string') {
      const s = item.trim();
      if (!s) return;
      if (isIdLike(s)) {
        if (!acc.uuid) acc.uuid = s;
        return;
      }
      const head = s.charAt(0);
      if (head === '{' || head === '[') {
        try {
          this._absorb(JSON.parse(s), acc, depth + 1);
          return;
        } catch (e) { /* 普通文本 */ }
      }
      if (s.length > acc.text.length) acc.text = s;
      return;
    }
    if (typeof item === 'boolean') {
      if (item) acc.confirmed = true;
      return;
    }
    if (typeof item === 'object') {
      if (item.editConfirmed === true || item.confirmed === true) acc.confirmed = true;
      if (item.editCanceled === true || item.canceled === true) acc.canceled = true;
      const u = item.uuid || item.calledTaskUuid || item.taskUuid;
      if (typeof u === 'string' && u) acc.uuid = u;
      const t = normalizeTextEditValue(
        item.editText !== undefined ? item.editText
          : item.text !== undefined ? item.text
          : item.value !== undefined ? item.value
          : item.contents !== undefined ? item.contents
          : item.content
      );
      if (t && !isIdLike(t) && t.length >= acc.text.length) acc.text = t;
      if (!t && typeof item.data === 'string') this._absorb(item.data, acc, depth + 1);
    }
  }

  _probeText(uuid) {
    const m = this.manager;
    if (!m) return '';
    const names = ['getTextEditValue', 'getTextEditContent', 'getTextEditText', 'getCurrentTextEditValue', 'getEditText', 'getContent', 'getText', 'getValue'];
    for (let i = 0; i < names.length; i++) {
      const fn = m[names[i]];
      if (typeof fn !== 'function') continue;
      try {
        const v = uuid ? fn.call(m, uuid) : fn.call(m);
        if (typeof v === 'string' && v && !isIdLike(v)) return v;
      } catch (e) { /* ignore */ }
    }
    return '';
  }

  _deferClose(uuid) {
    if (!uuid) return;
    const self = this;
    setTimeout(function () {
      if (!self.manager) return;
      try { self.manager.closeTextEdit(uuid); } catch (e) { /* ignore */ }
    }, 60);
  }

  open(options) {
    const opts = options || {};
    const self = this;
    return new Promise((resolve) => {
      let m;
      try {
        m = this._ensureManager();
      } catch (e) {
        resolve({ confirmed: false, text: '', error: 'IM_UNAVAILABLE' });
        return;
      }
      if (this.uuid && this.manager) {
        try { this.manager.closeTextEdit(this.uuid); } catch (e2) { /* ignore */ }
        this.uuid = '';
        this._resolvePending({ confirmed: false, text: '' });
      }
      this._subscribe(m);
      const config = JSON.stringify({
        text: typeof opts.value === 'string' ? opts.value : '',
        placeholder: opts.placeholder || '请输入番剧名称',
        maxlength: opts.maxlength || 120,
        autofocus: true
      });
      let uuid = '';
      try {
        uuid = m.startTextEdit(config);
      } catch (e) {
        resolve({ confirmed: false, text: '', error: 'IM_START_FAIL' });
        return;
      }
      if (uuid && typeof uuid === 'object') uuid = uuid.uuid || uuid.value || '';
      this.uuid = typeof uuid === 'string' ? uuid : '';
      this.pending = { resolve: resolve };
      this.watchdog = setTimeout(function () {
        if (self.pending) {
          const u = self.uuid;
          self.uuid = '';
          self._resolvePending({ confirmed: false, text: '' });
          if (u) self._deferClose(u);
        }
      }, 90000);
    });
  }

  cancelPending(reason, closePanel) {
    if (!this.pending) return false;
    const uuid = this.uuid;
    this.uuid = '';
    this._resolvePending({ confirmed: false, text: '', canceled: true });
    if (closePanel) this._deferClose(uuid);
    return true;
  }

  dispose() {
    if (this.manager && this.moduleHandler) {
      try { this.manager.textEditFinished.off(this.moduleHandler); } catch (e) { /* ignore */ }
      this.moduleHandler = null;
    }
    if (this.busHandler) {
      try {
        if (this.busToken) $falcon.off('textEditFinished', this.busToken);
        else $falcon.off('textEditFinished', this.busHandler);
      } catch (e) { /* ignore */ }
      this.busHandler = null;
      this.busToken = 0;
    }
    this.cancelPending('dispose', false);
  }
}

export const input = new InputSession();
export const imeInput = input;
