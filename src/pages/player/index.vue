<template>
  <div class="bp-root" :style="rootStyle">
    <div
      class="bp-stage"
      :style="stageStyle"
      @click="onStageClick"
      @touchstart="onVideoTouchStart"
      @touchmove="onVideoTouchMove"
      @touchend="onVideoTouchEnd"
      @touchcancel="onVideoTouchCancel"
    >
      <hole v-if="holeVisible" class="bp-hole" :style="holeStyle" @click="onStageClick"></hole>
    </div>

    <template v-if="barVisible">
      <image
        class="bp-ctrl-backdrop"
        :style="rootStyle"
        :src="ctrlMaskImg"
        resize="cover"
        @click="onStageClick"
        @touchstart="onVideoTouchStart"
        @touchmove="onVideoTouchMove"
        @touchend="onVideoTouchEnd"
        @touchcancel="onVideoTouchCancel"
      ></image>

      <div class="bp-back-btn" @click="onBack">
        <image
          class="bp-back-ic"
          :src="sysBackIcon"
          :width="24"
          :height="24"
          resize="contain"
          @click="onBack"
        ></image>
      </div>

      <text class="bp-title" :style="titleStyle" @click="onStageClick">{{ videoTitle }}</text>

      <div v-if="isZoomed" class="bp-reset-btn" :style="resetBtnStyle" @click="onResetZoom">
        <text class="bp-reset-t" @click="onResetZoom">复位</text>
      </div>

      <div v-if="!rateOpen" class="bp-rate-btn" @click="onToggleRateMenu">
        <text class="bp-rate-t" @click="onToggleRateMenu">{{ rateValue }}X</text>
      </div>
      <div v-else class="bp-rate-panel" :style="ratePanelStyle">
        <div
          v-for="(r, idx) in rates"
          :key="'rt-' + r"
          class="bp-rate-cell"
        >
          <div v-if="idx > 0" class="bp-rate-div"></div>
          <div class="bp-rate-opt" @click="onSelectRate(idx)">
            <text
              :class="r === rateValue ? 'bp-rate-opt-t bp-rate-opt-on' : 'bp-rate-opt-t'"
              @click="onSelectRate(idx)"
            >{{ r }}X</text>
          </div>
        </div>
      </div>

      <div
        v-if="holeVisible && playState !== 'loading'"
        class="bp-center-play"
        :style="centerPlayStyle"
        @click="onTogglePlay"
      >
        <image
          class="bp-center-ic"
          :src="centerPlayIcon"
          :width="84"
          :height="64"
          resize="contain"
          @click="onTogglePlay"
        ></image>
      </div>

      <div class="bp-bottom-bar" :style="bottomBarStyle">
        <text class="bp-time">{{ curTimeText }}</text>
        <seekbar
          class="bp-seek"
          :style="{ width: seekBarW + 'px' }"
          :min="0"
          :max="SEEK_MAX"
          :step="1"
          :value="seekValue"
          activeColor="#509DEB"
          backgroundColor="rgba(255, 255, 255, 0.4)"
          handleColor="#FFFFFF"
          handleInnerColor="#FFFFFF"
          :trackSize="3"
          :handleSize="18"
          @changing="onSeekChanging"
          @change="onSeekChange"
        ></seekbar>
        <text class="bp-time bp-time-r">{{ durTimeText }}</text>
      </div>
    </template>

    <div
      v-if="!holeVisible || (statusNote && playState !== 'ended')"
      class="bp-overlay"
      :style="overlayStyle"
      @click="onStageClick"
    >
      <text class="bp-status-t">{{ statusNote || '正在初始化内置播放器…' }}</text>
    </div>

    <div v-if="zoomNote" class="bp-zoom-badge" :style="zoomBadgeStyle" @click="onStageClick">
      <text class="bp-zoom-t">{{ zoomNote }}</text>
    </div>
  </div>
</template>

<script>
import {
  openSession,
  pause as playerPause,
  resume as playerResume,
  seek as playerSeek,
  stop as playerStop,
  release as playerRelease,
  status as playerStatus,
  setVideoRect,
  setVideoZoom,
  setVideoZoomView,
  setRate as playerSetRate,
  getConnectedBluetoothMac,
  getHardwareInfo
} from '../../services/player.js';
import {
  ensureProfile,
  buildProfile,
  readFalconEnv,
  playVideoRectsFor,
  logicalRectToPhysicalRect
} from '../../services/device_profile.js';
import {
  SEEK_BAR_MAX,
  seekRatioFromValue,
  snapVideoScale,
  scaleVideoBox,
  clampVideoPan,
  panToPhysical,
  extractTouchPoint,
  touchPointerId,
  pinchDistance,
  pinchCenter,
  pinchScaleFromPoints,
  pinchPanFromPoints
} from '../../services/play_chrome.js';
import { logWarn } from '../../services/storage.js';
import ctrlMaskImg from '../../assets/icons/sys_ctrl_mask.png';
import sysBackIcon from '../../assets/icons/sys_back.png';
import sysPauseIcon from '../../assets/icons/sys_pause.png';
import sysPlayIcon from '../../assets/icons/sys_play.png';
import sysReplayIcon from '../../assets/icons/sys_replay.png';

const RATES = ['0.75', '1.0', '1.25', '1.5', '2.0'];
const SEEK_DEBOUNCE_MS = 250;
const BAR_AUTO_HIDE_MS = 5000;
const TAP_DELAY_MS = 260;
const TAP_DEDUP_MS = 60;

function fmtMs(ms) {
  const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const pad = (n) => (n < 10 ? '0' + n : '' + n);
  return h > 0 ? (h + ':' + pad(m) + ':' + pad(r)) : (pad(m) + ':' + pad(r));
}

export default {
  data() {
    const prof = buildProfile({ env: readFalconEnv() });
    const W = (prof && prof.logical && prof.logical.width) || 960;
    const H = (prof && prof.logical && prof.logical.height) || 266;
    return {
      SEEK_MAX: SEEK_BAR_MAX,
      ctrlMaskImg,
      sysBackIcon,
      sysPauseIcon,
      sysPlayIcon,
      sysReplayIcon,
      rates: RATES,
      profile: prof,
      screenW: W,
      screenH: H,
      barVisible: true,
      rateOpen: false,
      videoUrl: '',
      videoTitle: '内置播放器',
      userAgent: '',
      referer: '',
      startMs: 0,
      durationMs: 0,
      positionMs: 0,
      videoW: 640,
      videoH: 360,
      playState: 'loading', // loading | playing | paused | ended | error
      statusNote: '正在启动内置播放器…',
      holeVisible: false,
      seekDragMs: null,
      rateIdx: 1,
      rateValue: '1.0',
      videoScale: 1,
      videoPanX: 0,
      videoPanY: 0,
      zoomNote: ''
    };
  },
  computed: {
    stageH() {
      return this.screenH;
    },
    rootStyle() {
      return { width: this.screenW + 'px', height: this.screenH + 'px' };
    },
    stageStyle() {
      return { width: this.screenW + 'px', height: this.screenH + 'px' };
    },
    holeStyle() {
      return { width: this.screenW + 'px', height: this.screenH + 'px' };
    },
    isZoomed() {
      return Math.abs(this.videoScale - 1) > 0.01 || this.videoPanX !== 0 || this.videoPanY !== 0;
    },
    bottomBarW() {
      return Math.min(846, Math.max(300, this.screenW - 80));
    },
    bottomBarStyle() {
      const left = Math.round((this.screenW - this.bottomBarW) / 2);
      const top = Math.max(0, this.screenH - 48);
      return { left: left + 'px', top: top + 'px', width: this.bottomBarW + 'px', height: '36px' };
    },
    seekBarW() {
      return Math.max(120, this.bottomBarW - 128);
    },
    centerPlayStyle() {
      return {
        left: Math.round((this.screenW - 84) / 2) + 'px',
        top: Math.round((this.screenH - 64) / 2) + 'px'
      };
    },
    ratePanelStyle() {
      return { width: (this.rates.length * 84 + Math.max(0, this.rates.length - 1)) + 'px' };
    },
    titleStyle() {
      const rightReserve = (this.rateOpen ? 470 : 130) + (this.isZoomed ? 76 : 0);
      return { width: Math.max(100, this.screenW - 78 - rightReserve) + 'px' };
    },
    resetBtnStyle() {
      return { right: (this.rateOpen ? 464 : 120) + 'px' };
    },
    overlayStyle() {
      return {
        left: Math.round((this.screenW - 260) / 2) + 'px',
        top: Math.round((this.screenH - 44) / 2) + 'px',
        width: '260px'
      };
    },
    zoomBadgeStyle() {
      return {
        left: Math.round((this.screenW - 140) / 2) + 'px',
        top: '22px',
        width: '140px'
      };
    },
    centerPlayIcon() {
      if (this.playState === 'ended') return this.sysReplayIcon;
      if (this.playState === 'playing') return this.sysPauseIcon;
      return this.sysPlayIcon;
    },
    seekValue() {
      if (!(this.durationMs > 0)) return 0;
      const cur = this.seekDragMs == null ? this.positionMs : this.seekDragMs;
      return Math.max(0, Math.min(SEEK_BAR_MAX, Math.round((cur / this.durationMs) * SEEK_BAR_MAX)));
    },
    curTimeText() {
      return fmtMs(this.seekDragMs == null ? this.positionMs : this.seekDragMs);
    },
    durTimeText() {
      return fmtMs(this.durationMs);
    }
  },
  mounted() {
    this._pointers = {};
    this._pinch = null;
    this._pan = null;
    this._pinchSuppressUntil = 0;
    const opts = (this.$page && (this.$page.options || this.$page.loadOptions)) || {};
    this.loadFromOptions(opts);
  },
  beforeDestroy() {
    this.teardown();
  },
  methods: {
    noop() {},
    onShow() {
      if (!this.holeVisible && this.videoUrl && this.playState !== 'ended' && !this._startingOnMount) {
        this.startSession(this.positionMs || 0);
      }
    },
    onHide() {
      this.teardown();
    },
    onUnload() {
      this.teardown();
    },
    clearBarHideTimer() {
      if (this._barHideTimer) {
        clearTimeout(this._barHideTimer);
        this._barHideTimer = 0;
      }
    },
    clearTapTimer() {
      if (this._tapTimer) {
        clearTimeout(this._tapTimer);
        this._tapTimer = 0;
      }
    },
    scheduleBarHide() {
      this.clearBarHideTimer();
      if (!this.barVisible) return;
      if (this.playState !== 'playing') return;
      if (this.seekDragMs != null) return;
      this._barHideTimer = setTimeout(() => {
        this._barHideTimer = 0;
        if (this.playState === 'playing' && this.seekDragMs == null) {
          this.barVisible = false;
          this.rateOpen = false;
        }
      }, BAR_AUTO_HIDE_MS);
    },
    setBarVisible(visible) {
      const next = !!visible;
      this.barVisible = next;
      if (!next) this.rateOpen = false;
      if (next) this.scheduleBarHide();
      else this.clearBarHideTimer();
    },
    clearTimers() {
      if (this._pollTimer) {
        clearInterval(this._pollTimer);
        this._pollTimer = 0;
      }
      if (this._seekDebounceT) {
        clearTimeout(this._seekDebounceT);
        this._seekDebounceT = 0;
      }
      if (this._zoomNoteTimer) {
        clearTimeout(this._zoomNoteTimer);
        this._zoomNoteTimer = 0;
      }
      this.clearBarHideTimer();
      this.clearTapTimer();
    },
    async teardown() {
      this._sessionGen = (this._sessionGen || 0) + 1;
      this.clearTimers();
      this.holeVisible = false;
      try { await playerStop(); } catch (e) {}
      try { await playerRelease(); } catch (e2) {}
    },
    async loadFromOptions(opts) {
      const o = opts || {};
      const url = typeof o.url === 'string' ? o.url.trim() : '';
      this.videoTitle = (typeof o.title === 'string' && o.title.trim()) ? o.title.trim() : '内置播放器';
      this.userAgent = typeof o.userAgent === 'string' ? o.userAgent : '';
      this.referer = typeof o.referer === 'string' ? o.referer : '';
      this.startMs = Math.max(0, Math.round(Number(o.startMs) || 0));
      this.durationMs = Math.max(0, Math.round(Number(o.durationMs) || 0));
      this.positionMs = this.startMs;
      this.videoScale = 1;
      this.videoPanX = 0;
      this.videoPanY = 0;
      this.rateIdx = 1;
      this.rateValue = '1.0';
      this._pointers = {};
      this._pinch = null;
      this._pan = null;
      this._zoomViewKey = '';
      if (!url) {
        this.playState = 'error';
        this.statusNote = '播放地址为空';
        return;
      }
      this.videoUrl = url;
      this._startingOnMount = true;
      try {
        await this.startSession(this.startMs);
      } finally {
        this._startingOnMount = false;
      }
    },
    stageArea() {
      return { x: 0, y: 0, width: this.screenW, height: this.stageH };
    },
    computeGeometry() {
      const p = this.profile || buildProfile({});
      const area = this.stageArea();
      const fit = playVideoRectsFor(this.videoW || 640, this.videoH || 360, p, area);
      const pan = panToPhysical(this.videoPanX, this.videoPanY, p.transpose);
      const box = scaleVideoBox(fit.physical, this.videoScale, {
        full: true,
        panX: pan.x,
        panY: pan.y
      });
      const rView = logicalRectToPhysicalRect(area, p.logical, p.physical, p.direction);
      const view = {
        x: Math.round(rView.x) & ~1,
        y: (Math.round(rView.y) + Math.round(p.rowOffset || 0)) & ~1,
        width: Math.max(2, Math.round(rView.width) & ~1),
        height: Math.max(2, Math.round(rView.height) & ~1)
      };
      return { fit: fit, physical: box, view: view };
    },
    async syncZoomViewRect(view) {
      if (!view || this._zoomViewUnsupported) return;
      const key = view.x + ',' + view.y + ',' + view.width + ',' + view.height;
      if (key === this._zoomViewKey) return;
      const res = await setVideoZoomView(view.x, view.y, view.width, view.height);
      if (res && res.ok === false && res.code === 'PLAYER_UNSUPPORTED') {
        this._zoomViewUnsupported = true;
        return;
      }
      this._zoomViewKey = key;
    },
    async applyZoomGeometry() {
      if (!this.holeVisible) return;
      const g = this.computeGeometry();
      await this.syncZoomViewRect(g.view);
      const r = await setVideoZoom(g.physical.x, g.physical.y, g.physical.width, g.physical.height);
      if (r && r.ok === false && r.code === 'PLAYER_UNSUPPORTED') {
        await setVideoRect(g.physical.x, g.physical.y, g.physical.width, g.physical.height);
      }
    },
    async startSession(startAtMs) {
      const gen = (this._sessionGen || 0) + 1;
      this._sessionGen = gen;
      this.clearTimers();
      this.playState = 'loading';
      this.statusNote = '正在启动解码器…';
      this.holeVisible = false;
      this._didAutoHideForSession = false;
      this.barVisible = true;
      this.rateOpen = false;
      try { await playerStop(); } catch (e) {}

      let hw = { hardwareModel: '', boardModel: '' };
      try { hw = await getHardwareInfo(); } catch (e) {}
      const p = await ensureProfile({ hw });
      if (this._sessionGen !== gen) return;
      this.profile = p;
      if (p && p.logical) {
        this.screenW = p.logical.width;
        this.screenH = p.logical.height;
      }

      let btMac = '';
      try { btMac = await getConnectedBluetoothMac(); } catch (e2) {}
      if (this._sessionGen !== gen) return;

      const audioDevice = btMac ? ('bluealsa:DEV=' + btMac + ',PROFILE=a2dp') : '';
      const g = this.computeGeometry();
      this._appliedVideoDims = this.videoW + 'x' + this.videoH;

      const openRes = await openSession({
        input: this.videoUrl,
        startMs: Math.max(0, Math.round(startAtMs || 0)),
        durationMs: this.durationMs,
        fps: 24,
        audio: true,
        transpose: p.transpose,
        rect: g.physical,
        audioDevice: audioDevice,
        userAgent: this.userAgent,
        referer: this.referer,
        panelOffset: p.panelXOffset,
        planeId: p.planeId,
        swScale: p.swScale,
        bufScale: p.bufScale,
        logicalW: this.screenW,
        logicalH: this.screenH
      });
      if (this._sessionGen !== gen) return;
      if (!openRes || openRes.ok === false) {
        this.playState = 'error';
        this.statusNote = (openRes && openRes.message) || '播放器启动失败';
        logWarn('[builtin-player] open failed: ' + this.statusNote);
        return;
      }

      this.holeVisible = true;
      await this.syncZoomViewRect(g.view);
      if (Number(this.rateValue) !== 1.0) {
        await playerSetRate(Number(this.rateValue));
      }
      this.startPolling(gen);
    },
    startPolling(gen) {
      if (this._pollTimer) clearInterval(this._pollTimer);
      this._pollTimer = setInterval(async () => {
        if (this._sessionGen !== gen) return;
        try {
          const st = await playerStatus();
          if (this._sessionGen !== gen || !st) return;
          const curFrames = Number(st.frames) || 0;
          this._lastFrames = curFrames;
          if (this._seekPendingAt) {
            const elapsed = Date.now() - this._seekPendingAt;
            const posClose = typeof st.positionMs === 'number' &&
              Math.abs(st.positionMs - this._seekPendingTarget) <= 2500;
            const frameAdvanced = curFrames > (this._seekFrames0 || 0);
            if (frameAdvanced || posClose || elapsed > 3000) {
              this._seekPendingAt = 0;
              if (this.statusNote === '定位中…') this.statusNote = '';
            }
          }
          if (!this._seekPendingAt && this.seekDragMs == null && typeof st.positionMs === 'number' && st.positionMs >= 0) {
            this.positionMs = st.positionMs;
          }
          if (typeof st.durationMs === 'number' && st.durationMs > 0) {
            this.durationMs = st.durationMs;
          }
          const vw = Number(st.videoWidth) || 0;
          const vh = Number(st.videoHeight) || 0;
          if (vw > 0 && vh > 0 && (vw + 'x' + vh) !== this._appliedVideoDims) {
            this.videoW = vw;
            this.videoH = vh;
            this._appliedVideoDims = vw + 'x' + vh;
            this.applyZoomGeometry();
          }
          const prevState = this.playState;
          if (st.state === 'playing' || st.state === 'PLAYING') {
            this.playState = 'playing';
            this.statusNote = '';
          } else if (st.state === 'paused' || st.state === 'PAUSED') {
            this.playState = 'paused';
            this.statusNote = '';
          } else if (st.state === 'ended' || st.state === 'ENDED' || st.eof) {
            this.playState = 'ended';
            this.statusNote = '播放完成';
          } else if (st.state === 'error' || st.state === 'ERROR') {
            this.playState = 'error';
            this.statusNote = st.lastErrorMsg || st.error || '播放出错';
          } else if (st.firstFrame || st.frames > 0) {
            this.playState = 'playing';
            this.statusNote = '';
          }
          if (this.playState === 'playing') {
            if (!this._didAutoHideForSession) {
              this._didAutoHideForSession = true;
              this.scheduleBarHide();
            } else if (prevState !== 'playing' && this.barVisible) {
              this.scheduleBarHide();
            }
          } else if (prevState !== this.playState && (this.playState === 'paused' || this.playState === 'ended' || this.playState === 'error')) {
            this.setBarVisible(true);
          }
        } catch (e) {}
      }, 400);
    },
    onStageClick() {
      const now = Date.now();
      if (now - (this._uiHandledAt || 0) < 120) return;
      if (now - (this._tapAt || 0) < TAP_DEDUP_MS) return;
      this._tapAt = now;
      if (now < (this._pinchSuppressUntil || 0)) return;
      if (this.playState === 'error') {
        this.setBarVisible(true);
        this.startSession(this.positionMs || 0);
        return;
      }
      if (this.rateOpen) {
        this.rateOpen = false;
        this.scheduleBarHide();
        return;
      }
      if (this._tapTimer) {
        clearTimeout(this._tapTimer);
        this._tapTimer = 0;
        if (this.playState === 'playing' || this.playState === 'paused' || this.playState === 'ended') {
          this.onTogglePlay();
        }
        return;
      }
      this._tapTimer = setTimeout(() => {
        this._tapTimer = 0;
        this.setBarVisible(!this.barVisible);
      }, TAP_DELAY_MS);
    },
    async onTogglePlay() {
      const now = Date.now();
      this._uiHandledAt = now;
      this.clearTapTimer();
      if (now - (this._toggleAt || 0) < TAP_DEDUP_MS) return;
      this._toggleAt = now;
      if (this.playState === 'ended') {
        this.positionMs = 0;
        this.setBarVisible(true);
        await this.startSession(0);
        return;
      }
      if (this.playState === 'playing') {
        this.playState = 'paused';
        this.setBarVisible(true);
        await playerPause();
      } else if (this.playState === 'paused') {
        this.playState = 'playing';
        this.scheduleBarHide();
        await playerResume();
      }
    },
    async onSeekBy(deltaMs) {
      if (!(this.durationMs > 0)) return;
      const target = Math.max(0, Math.min(this.durationMs - 1000, Math.round(this.positionMs + deltaMs)));
      this.scheduleBarHide();
      await this.seekTo(target);
    },
    onSeekChanging(v) {
      this._uiHandledAt = Date.now();
      if (!(this.durationMs > 0)) return;
      this.clearBarHideTimer();
      const r = seekRatioFromValue(v, SEEK_BAR_MAX);
      if (r == null) return;
      this.seekDragMs = Math.round(this.durationMs * r);
    },
    onSeekChange(v) {
      this._uiHandledAt = Date.now();
      if (!(this.durationMs > 0)) {
        this.seekDragMs = null;
        return;
      }
      const r = seekRatioFromValue(v, SEEK_BAR_MAX);
      if (r != null) this.seekDragMs = Math.round(this.durationMs * r);
      const target = this.seekDragMs;
      this.seekDragMs = null;
      this.scheduleBarHide();
      if (target == null) return;
      this.positionMs = Math.max(0, Math.min(this.durationMs - 1000, Math.floor(target)));
      if (this._seekDebounceT) {
        clearTimeout(this._seekDebounceT);
        this._seekDebounceT = 0;
      }
      this._seekDebounceT = setTimeout(() => {
        this._seekDebounceT = 0;
        this.seekTo(target);
      }, SEEK_DEBOUNCE_MS);
    },
    async seekTo(targetMs) {
      if (!(this.durationMs > 0)) return;
      const goal = Math.max(0, Math.min(this.durationMs - 1000, Math.floor(Number(targetMs) || 0)));
      if (this.playState === 'ended') {
        this.positionMs = goal;
        await this.startSession(goal);
        return;
      }
      this.positionMs = goal;
      this.statusNote = '定位中…';
      this._seekFrames0 = this._lastFrames || 0;
      this._seekPendingTarget = goal;
      this._seekPendingAt = Date.now();
      await playerSeek(goal);
    },
    onToggleRateMenu() {
      const now = Date.now();
      this._uiHandledAt = now;
      this.clearTapTimer();
      if (now - (this._rateBtnAt || 0) < TAP_DEDUP_MS) return;
      this._rateBtnAt = now;
      this.rateOpen = !this.rateOpen;
      this.scheduleBarHide();
    },
    async onSelectRate(idx) {
      const now = Date.now();
      this._uiHandledAt = now;
      this.clearTapTimer();
      if (now - (this._rateOptAt || 0) < TAP_DEDUP_MS) return;
      this._rateOptAt = now;
      const i = Math.max(0, Math.min(RATES.length - 1, Number(idx) || 0));
      this.rateIdx = i;
      this.rateValue = RATES[i];
      this.rateOpen = false;
      await playerSetRate(Number(this.rateValue));
      this.showZoomBadge('倍速 ' + this.rateValue + 'X');
      this.scheduleBarHide();
    },
    showZoomBadge(text) {
      this.zoomNote = text || '';
      if (this._zoomNoteTimer) clearTimeout(this._zoomNoteTimer);
      if (!text) return;
      this._zoomNoteTimer = setTimeout(() => { this.zoomNote = ''; }, 1400);
    },
    async onResetZoom() {
      this._uiHandledAt = Date.now();
      this.clearTapTimer();
      this.videoScale = 1;
      this.videoPanX = 0;
      this.videoPanY = 0;
      this.showZoomBadge('画面已复位 100%');
      this.scheduleBarHide();
      await this.applyZoomGeometry();
    },
    onVideoTouchStart(e) {
      const touches = (e && (e.changedTouches || e.touches)) || [];
      for (let i = 0; i < touches.length; i++) {
        const pt = extractTouchPoint(touches[i]);
        if (pt) this._pointers[touchPointerId(touches[i], i)] = pt;
      }
      const keys = Object.keys(this._pointers);
      if (keys.length >= 2) {
        this.clearTapTimer();
        const p1 = this._pointers[keys[0]];
        const p2 = this._pointers[keys[1]];
        const d = pinchDistance(p1, p2);
        const c = pinchCenter(p1, p2);
        if (d >= 10 && c) {
          this._pan = null;
          this._pinch = {
            dist: d,
            center: c,
            scale: this.videoScale,
            panX: this.videoPanX,
            panY: this.videoPanY
          };
          this._pinchSuppressUntil = Date.now() + 400;
        }
      } else if (keys.length === 1 && this.isZoomed) {
        this._pan = {
          startPt: this._pointers[keys[0]],
          startPanX: this.videoPanX,
          startPanY: this.videoPanY,
          moved: false
        };
      }
    },
    onVideoTouchMove(e) {
      const touches = (e && (e.changedTouches || e.touches)) || [];
      for (let i = 0; i < touches.length; i++) {
        const pt = extractTouchPoint(touches[i]);
        if (pt) this._pointers[touchPointerId(touches[i], i)] = pt;
      }
      const keys = Object.keys(this._pointers);
      if (this._pinch && keys.length >= 2) {
        const p1 = this._pointers[keys[0]];
        const p2 = this._pointers[keys[1]];
        const nextScale = pinchScaleFromPoints(p1, p2, this._pinch.dist, this._pinch.scale, true);
        const curCenter = pinchCenter(p1, p2);
        if (nextScale != null && curCenter) {
          const area = this.stageArea();
          const fit = playVideoRectsFor(this.videoW || 640, this.videoH || 360, this.profile, area);
          const rawPan = pinchPanFromPoints(
            this._pinch.center,
            curCenter,
            { x: this._pinch.panX, y: this._pinch.panY },
            this._pinch.scale,
            nextScale,
            { x: area.width / 2, y: area.height / 2 }
          );
          const clamped = clampVideoPan(rawPan.x, rawPan.y, {
            full: true,
            scale: nextScale,
            viewportW: area.width,
            viewportH: area.height,
            fitW: fit.logical.width,
            fitH: fit.logical.height
          });
          this.videoScale = nextScale;
          this.videoPanX = clamped.x;
          this.videoPanY = clamped.y;
          this._pinchSuppressUntil = Date.now() + 400;
          this.showZoomBadge(Math.round(nextScale * 100) + '%');
          this.applyZoomGeometry();
        }
        return;
      }
      if (this._pan && keys.length === 1) {
        const cur = this._pointers[keys[0]];
        const dx = cur.x - this._pan.startPt.x;
        const dy = cur.y - this._pan.startPt.y;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
          this.clearTapTimer();
          this._pan.moved = true;
          this._pinchSuppressUntil = Date.now() + 350;
          const area = this.stageArea();
          const fit = playVideoRectsFor(this.videoW || 640, this.videoH || 360, this.profile, area);
          const clamped = clampVideoPan(this._pan.startPanX + dx, this._pan.startPanY + dy, {
            full: true,
            scale: this.videoScale,
            viewportW: area.width,
            viewportH: area.height,
            fitW: fit.logical.width,
            fitH: fit.logical.height
          });
          this.videoPanX = clamped.x;
          this.videoPanY = clamped.y;
          this.applyZoomGeometry();
        }
      }
    },
    onVideoTouchEnd(e) {
      const touches = (e && (e.changedTouches || e.touches)) || [];
      for (let i = 0; i < touches.length; i++) {
        delete this._pointers[touchPointerId(touches[i], i)];
      }
      if (this._pinch && Object.keys(this._pointers).length < 2) {
        const snapped = snapVideoScale(this.videoScale, true);
        if (snapped !== this.videoScale) {
          this.videoScale = snapped;
          if (snapped === 1) {
            this.videoPanX = 0;
            this.videoPanY = 0;
          }
          this.applyZoomGeometry();
        }
        this._pinch = null;
        this._pinchSuppressUntil = Date.now() + 350;
      }
      if (Object.keys(this._pointers).length === 0) {
        this._pan = null;
      }
    },
    onVideoTouchCancel() {
      this._pointers = {};
      this._pinch = null;
      this._pan = null;
    },
    async onBack() {
      const now = Date.now();
      this._uiHandledAt = now;
      this.clearTapTimer();
      await this.teardown();
      try {
        if (typeof $falcon !== 'undefined' && $falcon) {
          if (typeof $falcon.closePageByName === 'function') {
            $falcon.closePageByName('player');
            return;
          }
          if (this.$page && typeof this.$page.finish === 'function') {
            this.$page.finish();
            return;
          }
          if (typeof $falcon.popBack === 'function') {
            $falcon.popBack();
            return;
          }
          if (typeof $falcon.navBack === 'function') {
            $falcon.navBack();
            return;
          }
          if (typeof $falcon.navTo === 'function') {
            $falcon.navTo('index');
            return;
          }
        }
      } catch (e) {}
      try {
        if (this.$page && typeof this.$page.finish === 'function') this.$page.finish();
      } catch (e2) {}
    }
  }
};
</script>

<style lang="less">
.bp-root {
  background-color: #000000;
  position: relative;
}

.bp-stage {
  position: absolute;
  left: 0px;
  top: 0px;
  background-color: #000000;
}

.bp-hole {
  background-color: rgba(0, 0, 0, 0);
}

.bp-ctrl-backdrop {
  position: absolute;
  left: 0px;
  top: 0px;
}

.bp-back-btn {
  position: absolute;
  left: 16px;
  top: 16px;
  width: 48px;
  height: 48px;
  border-radius: 12px;
  background-color: rgba(52, 54, 66, 0.5);
  justify-content: center;
  align-items: center;
}

.bp-back-ic {
  width: 24px;
  height: 24px;
}

.bp-title {
  position: absolute;
  left: 78px;
  top: 26px;
  height: 28px;
  line-height: 28px;
  font-size: 20px;
  color: #FFFFFF;
  font-weight: 500;
  lines: 1;
  text-overflow: ellipsis;
}

.bp-reset-btn {
  position: absolute;
  top: 22px;
  height: 36px;
  padding-left: 10px;
  padding-right: 10px;
  border-radius: 10px;
  background-color: rgba(52, 54, 66, 0.5);
  justify-content: center;
  align-items: center;
}

.bp-reset-t {
  font-size: 14px;
  line-height: 18px;
  color: #FCD34D;
  font-weight: 600;
}

.bp-rate-btn {
  position: absolute;
  right: 30px;
  top: 20px;
  width: 80px;
  height: 40px;
  border-radius: 12px;
  background-color: rgba(52, 54, 66, 0.5);
  justify-content: center;
  align-items: center;
}

.bp-rate-t {
  font-size: 18px;
  line-height: 22px;
  color: #28C7B2;
  font-weight: 600;
}

.bp-rate-panel {
  position: absolute;
  right: 30px;
  top: 20px;
  height: 40px;
  border-radius: 12px;
  background-color: rgba(52, 54, 66, 0.5);
  flex-direction: row;
  align-items: center;
}

.bp-rate-cell {
  flex-direction: row;
  align-items: center;
}

.bp-rate-div {
  width: 1px;
  height: 14px;
  background-color: rgba(255, 255, 255, 0.3);
}

.bp-rate-opt {
  width: 84px;
  height: 40px;
  justify-content: center;
  align-items: center;
}

.bp-rate-opt-t {
  font-size: 18px;
  line-height: 22px;
  color: #FFFFFF;
  font-weight: 600;
}

.bp-rate-opt-on {
  color: #28C7B2;
}

.bp-center-play {
  position: absolute;
  width: 84px;
  height: 64px;
  justify-content: center;
  align-items: center;
}

.bp-center-ic {
  width: 84px;
  height: 64px;
}

.bp-bottom-bar {
  position: absolute;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
}

.bp-time {
  width: 60px;
  font-size: 18px;
  line-height: 24px;
  color: #FFFFFF;
  font-weight: 400;
}

.bp-time-r {
  text-align: right;
}

.bp-seek {
  height: 36px;
}

.bp-overlay {
  position: absolute;
  padding-left: 16px;
  padding-right: 16px;
  padding-top: 10px;
  padding-bottom: 10px;
  border-radius: 10px;
  background-color: rgba(15, 23, 42, 0.78);
  align-items: center;
  justify-content: center;
}

.bp-status-t {
  font-size: 15px;
  line-height: 20px;
  color: #F8FAFC;
  text-align: center;
}

.bp-zoom-badge {
  position: absolute;
  padding-left: 10px;
  padding-right: 10px;
  padding-top: 6px;
  padding-bottom: 6px;
  border-radius: 8px;
  background-color: rgba(52, 54, 66, 0.75);
  align-items: center;
  justify-content: center;
}

.bp-zoom-t {
  font-size: 14px;
  line-height: 18px;
  color: #28C7B2;
  font-weight: 600;
  text-align: center;
}
</style>
