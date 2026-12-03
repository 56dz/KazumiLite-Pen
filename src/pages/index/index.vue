<template>
  <div class="kz-page" :style="st(L.page, mode === 'play' && playing ? null : theme.s.page)">
    <!-- ==================== 1. 浏览态：左栏 M3 Navigation Rail + 右侧内容区 ==================== -->
    <div v-if="mode === 'browse'" class="kz-body" :style="L.body">
      <div class="kz-nav" :style="st(L.nav, theme.s.nav)">
        <image class="kz-logo" :src="ic.logo" @click="onSwitchTab('calendar')"></image>
        <div
          v-for="t in navTabs"
          :key="t.id"
          class="kz-tab"
          :style="tab === t.id ? theme.s.tabOn : theme.s.tab"
          @click="onSwitchTab(t.id)"
        >
          <text
            class="kz-tab-t"
            :style="tab === t.id ? theme.s.tabTextOn : theme.s.tabText"
            @click="onSwitchTab(t.id)"
          >{{ t.label }}</text>
        </div>
      </div>

      <div class="kz-content" :style="L.content">
        <!-- 1.1 时间表 / 1.2 推荐番剧 -->
        <div v-if="tab === 'calendar' || tab === 'popular'" class="kz-content" :style="L.content">
          <div class="kz-topbar" :style="L.topBar">
            <scroller v-if="tab === 'calendar'" class="kz-chip-scroll" scroll-direction="horizontal">
              <div class="kz-chip-row">
                <div
                  v-for="w in weekdays"
                  :key="w.id"
                  class="kz-chip"
                  :style="calDay === w.id ? theme.s.chipOn : theme.s.chip"
                  @click="onPickWeekday(w.id)"
                >
                  <text class="kz-chip-t" :style="calDay === w.id ? theme.s.chipTextOn : theme.s.chipText" @click="onPickWeekday(w.id)">{{ w.label }}</text>
                </div>
              </div>
            </scroller>
            <scroller v-if="tab === 'popular'" class="kz-chip-scroll" scroll-direction="horizontal">
              <div class="kz-chip-row">
                <div
                  v-for="tg in popularTags"
                  :key="tg.id"
                  class="kz-chip"
                  :style="popTag === tg.id ? theme.s.chipOn : theme.s.chip"
                  @click="onPickPopTag(tg.id)"
                >
                  <text class="kz-chip-t" :style="popTag === tg.id ? theme.s.chipTextOn : theme.s.chipText" @click="onPickPopTag(tg.id)">{{ tg.label }}</text>
                </div>
              </div>
            </scroller>
            <div v-if="tab === 'calendar'" class="kz-top-act" :style="theme.s.btnTonal" @click="onCycleSeason">
              <text class="kz-top-act-t" :style="theme.s.btnTonalText" @click="onCycleSeason">{{ seasonLabel }}</text>
            </div>
            <div class="kz-top-act" :style="theme.s.btnMuted" @click="onRefreshCurrent">
              <text class="kz-top-act-t" :style="theme.s.text" @click="onRefreshCurrent">刷新</text>
            </div>
          </div>

          <scroller class="kz-scroll" :style="L.browseBody">
            <div v-if="browseStateText" class="kz-state-row" :style="L.wide">
              <text class="kz-state-t" :style="theme.s.textDim">{{ browseStateText }}</text>
            </div>
            <div class="kz-grid" :style="L.grid">
              <div
                v-for="it in activeAnimeList"
                :key="it.id"
                class="kz-card"
                :style="st(L.card, theme.s.card)"
                @click="onOpenDetail(it)"
              >
                <div class="kz-thumb-wrap" :style="st(L.thumb, theme.s.cardHi)" @click="onOpenDetail(it)">
                  <image class="kz-thumb" :style="L.thumb" :src="it.cover || ic.logo" resize="cover" @click="onOpenDetail(it)"></image>
                </div>
                <div class="kz-card-info" :style="L.vinfo" @click="onOpenDetail(it)">
                  <div class="kz-card-title-box" @click="onOpenDetail(it)">
                    <text class="kz-card-title" :style="theme.s.text" @click="onOpenDetail(it)">{{ it.nameCn || it.name }}</text>
                  </div>
                  <div class="kz-card-meta-row" @click="onOpenDetail(it)">
                    <text class="kz-card-meta" :style="theme.s.textDim" @click="onOpenDetail(it)">{{ it.airDate || '番剧' }}</text>
                    <text v-if="it.score" class="kz-card-score" :style="theme.s.accentText" @click="onOpenDetail(it)">★ {{ it.score }}</text>
                  </div>
                </div>
              </div>
            </div>
            <div v-if="tab === 'popular' && popHasMore && !popLoading" class="kz-more-btn" :style="st(L.wide, theme.s.card)" @click="onLoadMorePopular">
              <text class="kz-more-t" :style="theme.s.accentText" @click="onLoadMorePopular">加载更多番剧</text>
            </div>
          </scroller>
        </div>

        <!-- 1.3 搜索页（规则聚合搜索 / Bangumi 搜索） -->
        <div v-if="tab === 'search'" class="kz-content" :style="L.content">
          <div class="kz-search-head" :style="L.wide">
            <div class="kz-searchbar" :style="theme.s.card" @click="onOpenSearchInput">
              <text class="kz-search-ph" :style="searchKw ? theme.s.text : theme.s.textDim" @click="onOpenSearchInput">{{ searchKw || '点击输入番剧关键词…' }}</text>
              <text class="kz-card-meta" :style="theme.s.accentText" @click="onOpenSearchInput">{{ searchLoading ? '搜索中…' : '输入' }}</text>
            </div>
            <div class="kz-search-mode-btn" :style="theme.s.btnTonal" @click="onToggleSearchMode">
              <text class="kz-search-mode-t" :style="theme.s.btnTonalText" @click="onToggleSearchMode">{{ searchMode === 'rules' ? '规则聚合' : 'Bangumi' }}</text>
            </div>
          </div>
          <scroller class="kz-scroll" :style="L.browseBody">
            <div v-if="searchHistory.length && !searchRuleHits.length && !searchBgmHits.length" class="kz-hist-wrap">
              <div class="kz-hist-head">
                <text class="kz-hist-lbl" :style="theme.s.textDim">搜索历史</text>
                <text class="kz-card-meta" :style="theme.s.accentText" @click="onClearSearchHistory">清空</text>
              </div>
              <div class="kz-hist-chips">
                <div v-for="hw in searchHistory" :key="hw" class="kz-hchip" :style="theme.s.chip" @click="onPickSearchWord(hw)">
                  <text class="kz-chip-t" :style="theme.s.text" @click="onPickSearchWord(hw)">{{ hw }}</text>
                </div>
              </div>
            </div>
            <div v-if="searchStatusText" class="kz-state-row" :style="L.wide">
              <text class="kz-state-t" :style="theme.s.textDim">{{ searchStatusText }}</text>
            </div>
            <div v-if="searchMode === 'rules' && searchRuleHits.length" class="kz-rule-hit-list">
              <div v-for="h in searchRuleHits" :key="h.key" class="kz-hit-card" :style="theme.s.card" @click="onOpenRuleHit(h)">
                <text class="kz-hit-name" :style="theme.s.text" @click="onOpenRuleHit(h)">{{ h.name }}</text>
                <text class="kz-hit-rule" :style="theme.s.accentText" @click="onOpenRuleHit(h)">源：{{ h.ruleName }}</text>
              </div>
            </div>
            <div v-if="searchMode === 'bgm' && searchBgmHits.length" class="kz-grid" :style="L.grid">
              <div v-for="it in searchBgmHits" :key="it.id" class="kz-card" :style="st(L.card, theme.s.card)" @click="onOpenDetail(it)">
                <div class="kz-thumb-wrap" :style="st(L.thumb, theme.s.cardHi)" @click="onOpenDetail(it)">
                  <image class="kz-thumb" :style="L.thumb" :src="it.cover || ic.logo" resize="cover" @click="onOpenDetail(it)"></image>
                </div>
                <div class="kz-card-info" :style="L.vinfo" @click="onOpenDetail(it)">
                  <div class="kz-card-title-box" @click="onOpenDetail(it)"><text class="kz-card-title" :style="theme.s.text" @click="onOpenDetail(it)">{{ it.nameCn || it.name }}</text></div>
                  <div class="kz-card-meta-row" @click="onOpenDetail(it)">
                    <text class="kz-card-meta" :style="theme.s.textDim" @click="onOpenDetail(it)">{{ it.airDate || '番剧' }}</text>
                    <text v-if="it.score" class="kz-card-score" :style="theme.s.accentText" @click="onOpenDetail(it)">★ {{ it.score }}</text>
                  </div>
                </div>
              </div>
            </div>
          </scroller>
        </div>

        <!-- 1.4 追番与观看历史 -->
        <div v-if="tab === 'library'" class="kz-content" :style="L.content">
          <div class="kz-topbar" :style="L.topBar">
            <div class="kz-chip" :style="libSub === 'collect' ? theme.s.chipOn : theme.s.chip" @click="onSwitchLibSub('collect')">
              <text class="kz-chip-t" :style="libSub === 'collect' ? theme.s.chipTextOn : theme.s.chipText" @click="onSwitchLibSub('collect')">追番收藏</text>
            </div>
            <div class="kz-chip" :style="libSub === 'history' ? theme.s.chipOn : theme.s.chip" @click="onSwitchLibSub('history')">
              <text class="kz-chip-t" :style="libSub === 'history' ? theme.s.chipTextOn : theme.s.chipText" @click="onSwitchLibSub('history')">观看历史</text>
            </div>
            <div v-if="libSub === 'history' && historyList.length" class="kz-top-act" :style="theme.s.btnMuted" @click="onClearHistory">
              <text class="kz-top-act-t" :style="theme.s.text" @click="onClearHistory">清空历史</text>
            </div>
          </div>
          <scroller class="kz-scroll" :style="L.browseBody">
            <div v-if="libSub === 'collect'" class="kz-grid" :style="L.grid">
              <div v-for="c in collects" :key="c.id" class="kz-card" :style="st(L.card, theme.s.card)" @click="onOpenDetail(c)">
                <div class="kz-thumb-wrap" :style="st(L.thumb, theme.s.cardHi)" @click="onOpenDetail(c)">
                  <image class="kz-thumb" :style="L.thumb" :src="c.cover || ic.logo" resize="cover" @click="onOpenDetail(c)"></image>
                </div>
                <div class="kz-card-info" :style="L.vinfo" @click="onOpenDetail(c)">
                  <div class="kz-card-title-box" @click="onOpenDetail(c)"><text class="kz-card-title" :style="theme.s.text" @click="onOpenDetail(c)">{{ c.nameCn || c.name }}</text></div>
                  <div class="kz-card-meta-row" @click="onOpenDetail(c)">
                    <text class="kz-card-meta" :style="theme.s.accentText" @click="onOpenDetail(c)">{{ collectLabel(c.collectType) }}</text>
                  </div>
                </div>
              </div>
            </div>
            <div v-if="libSub === 'collect' && !collects.length" class="kz-state-row" :style="L.wide">
              <text class="kz-state-t" :style="theme.s.textDim">暂无追番收藏，在番剧详情页点击“追番”即可加入</text>
            </div>
            <div v-if="libSub === 'history'" class="kz-list-wrap">
              <div v-for="h in historyList" :key="h.key" class="kz-row-card" :style="theme.s.card" @click="onResumeHistory(h)">
                <div class="kz-row-main" @click="onResumeHistory(h)">
                  <text class="kz-row-title" :style="theme.s.text" @click="onResumeHistory(h)">{{ h.nameCn || h.name }}</text>
                  <text class="kz-row-sub" :style="theme.s.textDim" @click="onResumeHistory(h)">{{ h.ruleName }} · {{ h.epName }} · {{ h.posText }}</text>
                </div>
                <div class="kz-row-val" :style="theme.s.btnTonal" @click="onResumeHistory(h)">
                  <text class="kz-row-val-t" :style="theme.s.btnTonalText" @click="onResumeHistory(h)">续播</text>
                </div>
              </div>
              <div v-if="!historyList.length" class="kz-state-row" :style="L.wide">
                <text class="kz-state-t" :style="theme.s.textDim">暂无观看记录</text>
              </div>
            </div>
          </scroller>
        </div>

        <!-- 1.5 我的：主题 / 规则仓库 / 弹幕 / 更新 -->
        <div v-if="tab === 'mine'" class="kz-content" :style="L.content">
          <div class="kz-topbar" :style="L.topBar">
            <div class="kz-chip" :style="mineSub === 'settings' ? theme.s.chipOn : theme.s.chip" @click="onSwitchMineSub('settings')">
              <text class="kz-chip-t" :style="mineSub === 'settings' ? theme.s.chipTextOn : theme.s.chipText" @click="onSwitchMineSub('settings')">外观与播放</text>
            </div>
            <div class="kz-chip" :style="mineSub === 'rules' ? theme.s.chipOn : theme.s.chip" @click="onSwitchMineSub('rules')">
              <text class="kz-chip-t" :style="mineSub === 'rules' ? theme.s.chipTextOn : theme.s.chipText" @click="onSwitchMineSub('rules')">规则源 ({{ rules.length }})</text>
            </div>
            <div class="kz-chip" :style="mineSub === 'about' ? theme.s.chipOn : theme.s.chip" @click="onSwitchMineSub('about')">
              <text class="kz-chip-t" :style="mineSub === 'about' ? theme.s.chipTextOn : theme.s.chipText" @click="onSwitchMineSub('about')">关于与更新</text>
            </div>
          </div>
          <scroller class="kz-scroll" :style="L.browseBody">
            <div v-if="mineSub === 'settings'" class="kz-list-wrap">
              <div class="kz-row-card" :style="theme.s.card" @click="onCycleThemeColor">
                <div class="kz-row-main" @click="onCycleThemeColor">
                  <text class="kz-row-title" :style="theme.s.text" @click="onCycleThemeColor">Material 3 主题色</text>
                  <text class="kz-row-sub" :style="theme.s.textDim" @click="onCycleThemeColor">沿用 Kazumi 调色板</text>
                </div>
                <div class="kz-row-val" :style="theme.s.btnTonal" @click="onCycleThemeColor">
                  <text class="kz-row-val-t" :style="theme.s.btnTonalText" @click="onCycleThemeColor">{{ theme.colorLabel }}</text>
                </div>
              </div>
              <div class="kz-row-card" :style="theme.s.card" @click="onCycleThemeMode">
                <div class="kz-row-main" @click="onCycleThemeMode">
                  <text class="kz-row-title" :style="theme.s.text" @click="onCycleThemeMode">明暗模式</text>
                  <text class="kz-row-sub" :style="theme.s.textDim" @click="onCycleThemeMode">深色 / OLED 黑 / 浅色</text>
                </div>
                <div class="kz-row-val" :style="theme.s.btnTonal" @click="onCycleThemeMode">
                  <text class="kz-row-val-t" :style="theme.s.btnTonalText" @click="onCycleThemeMode">{{ theme.modeLabel }}</text>
                </div>
              </div>
              <div class="kz-row-card" :style="theme.s.card" @click="onProbeRulesAvailability">
                <div class="kz-row-main" @click="onProbeRulesAvailability">
                  <text class="kz-row-title" :style="theme.s.text" @click="onProbeRulesAvailability">检测可用流</text>
                  <text class="kz-row-sub" :style="theme.s.textDim" @click="onProbeRulesAvailability">{{ ruleProbeNote || '检测各流可用性、连接延迟与连接速率并排序' }}</text>
                </div>
                <div class="kz-row-val" :style="theme.s.btnPrimary" @click="onProbeRulesAvailability">
                  <text class="kz-row-val-t" :style="theme.s.btnPrimaryText" @click="onProbeRulesAvailability">{{ ruleProbing ? '检测中…' : '检测' }}</text>
                </div>
              </div>
              <div class="kz-row-card" :style="theme.s.card" @click="onToggleAutoNext">
                <div class="kz-row-main" @click="onToggleAutoNext">
                  <text class="kz-row-title" :style="theme.s.text" @click="onToggleAutoNext">自动连播下一集</text>
                  <text class="kz-row-sub" :style="theme.s.textDim" @click="onToggleAutoNext">当前剧集播完后自动切下一集</text>
                </div>
                <div class="kz-row-val" :style="settings.autoNextEp ? theme.s.btnTonal : theme.s.btnMuted" @click="onToggleAutoNext">
                  <text class="kz-row-val-t" :style="settings.autoNextEp ? theme.s.btnTonalText : theme.s.textDim" @click="onToggleAutoNext">{{ settings.autoNextEp ? '开启' : '关闭' }}</text>
                </div>
              </div>
              <div class="kz-row-card" :style="theme.s.card" @click="onCycleBangumiAccel">
                <div class="kz-row-main" @click="onCycleBangumiAccel">
                  <text class="kz-row-title" :style="theme.s.text" @click="onCycleBangumiAccel">Bangumi 数据源</text>
                  <text class="kz-row-sub" :style="theme.s.textDim" @click="onCycleBangumiAccel">镜像 (api.kazumi.fyi) / 直连 (bgm.tv)</text>
                </div>
                <div class="kz-row-val" :style="theme.s.btnTonal" @click="onCycleBangumiAccel">
                  <text class="kz-row-val-t" :style="theme.s.btnTonalText" @click="onCycleBangumiAccel">{{ settings.bangumiAccel === 'direct' ? '直连' : '镜像' }}</text>
                </div>
              </div>
              <div class="kz-row-card" :style="theme.s.card" @click="onCycleBufferSec">
                <div class="kz-row-main" @click="onCycleBufferSec">
                  <text class="kz-row-title" :style="theme.s.text" @click="onCycleBufferSec">视频缓冲时长</text>
                  <text class="kz-row-sub" :style="theme.s.textDim" @click="onCycleBufferSec">增大缓冲可减少弱网卡顿，下次播放生效</text>
                </div>
                <div class="kz-row-val" :style="settings.bufferSec > 0 ? theme.s.btnTonal : theme.s.btnMuted" @click="onCycleBufferSec">
                  <text class="kz-row-val-t" :style="settings.bufferSec > 0 ? theme.s.btnTonalText : theme.s.textDim" @click="onCycleBufferSec">{{ bufferSecLabel }}</text>
                </div>
              </div>
            </div>

            <div v-if="mineSub === 'rules'" class="kz-list-wrap">
              <div class="kz-row-card" :style="theme.s.card" @click="onProbeRulesAvailability">
                <div class="kz-row-main" @click="onProbeRulesAvailability">
                  <text class="kz-row-title" :style="theme.s.text" @click="onProbeRulesAvailability">检测可用播放源</text>
                  <text class="kz-row-sub" :style="theme.s.textDim" @click="onProbeRulesAvailability">{{ ruleProbeNote || '自动检测并关闭当前无法直连解析的源' }}</text>
                </div>
                <div class="kz-row-val" :style="theme.s.btnTonal" @click="onProbeRulesAvailability">
                  <text class="kz-row-val-t" :style="theme.s.btnTonalText" @click="onProbeRulesAvailability">{{ ruleProbing ? '检测中…' : '检测' }}</text>
                </div>
              </div>
              <div class="kz-row-card" :style="theme.s.card" @click="onSyncRuleShop">
                <div class="kz-row-main" @click="onSyncRuleShop">
                  <text class="kz-row-title" :style="theme.s.text" @click="onSyncRuleShop">同步在线规则仓库</text>
                  <text class="kz-row-sub" :style="theme.s.textDim" @click="onSyncRuleShop">{{ ruleSyncNote || '从 KazumiRules 拉取最新番剧源规则' }}</text>
                </div>
                <div class="kz-row-val" :style="theme.s.btnPrimary" @click="onSyncRuleShop">
                  <text class="kz-row-val-t" :style="theme.s.btnPrimaryText" @click="onSyncRuleShop">{{ ruleSyncing ? '同步中…' : '同步' }}</text>
                </div>
              </div>
              <div v-for="r in rules" :key="r.name" class="kz-row-card" :style="theme.s.card" @click="onToggleRuleEnabled(r.name)">
                <div class="kz-row-main" @click="onToggleRuleEnabled(r.name)">
                  <text class="kz-row-title" :style="theme.s.text" @click="onToggleRuleEnabled(r.name)">{{ r.name }}</text>
                  <text class="kz-row-sub" :style="theme.s.textDim" @click="onToggleRuleEnabled(r.name)">v{{ r.version }}{{ r.probeReason ? ' · ' + r.probeReason : '' }} · {{ r.baseURL }}</text>
                </div>
                <div class="kz-row-val" :style="r.enabled !== false ? theme.s.btnTonal : theme.s.btnMuted" @click="onToggleRuleEnabled(r.name)">
                  <text class="kz-row-val-t" :style="r.enabled !== false ? theme.s.btnTonalText : theme.s.textDim" @click="onToggleRuleEnabled(r.name)">{{ r.enabled !== false ? '启用' : '停用' }}</text>
                </div>
              </div>
            </div>

            <div v-if="mineSub === 'about'" class="kz-about-wrap">
              <div class="kz-about-left">
                <text class="kz-row-title" :style="theme.s.text">KazumiLite-Pen v{{ appVersion }}</text>
                <text class="kz-row-sub" :style="theme.s.textDim">有道词典笔 X6 Pro 移植版 Kazumi · RK3562 MPP 硬解 + KMS Overlay</text>
                <text class="kz-row-sub" :style="theme.s.textDim">开源仓库：https://github.com/56dz/KazumiLite-Pen</text>
                <div class="kz-more-btn" :style="theme.s.btnTonal" @click="onCheckAppUpdate">
                  <text class="kz-more-t" :style="theme.s.btnTonalText" @click="onCheckAppUpdate">{{ updStatusText || '检查更新' }}</text>
                </div>
              </div>
              <div v-if="aboutQrRows.length" class="kz-about-qr">
                <div v-for="(row, rIdx) in aboutQrRows" :key="rIdx" class="kz-aq-row">
                  <div v-for="(seg, sIdx) in row" :key="sIdx" :class="['kz-aq-seg', 'aq-l-' + seg.len, seg.dark ? 'qr-dark' : '']"></div>
                </div>
              </div>
            </div>
          </scroller>
        </div>
      </div>
    </div>

    <!-- ==================== 2. 详情态：左右分栏 ==================== -->
    <div v-if="mode === 'detail'" class="kz-det-page" :style="st(L.page, theme.s.page)">
      <div class="kz-det-left" :style="st(L.detailLeft, theme.s.nav)">
        <div class="kz-det-top">
          <div class="kz-back-pill" :style="theme.s.btnMuted" @click="onBackFromDetail">
            <image class="kz-back-ic" :src="ic.back" @click="onBackFromDetail"></image>
            <text class="kz-back-t" :style="theme.s.text" @click="onBackFromDetail">返回</text>
          </div>
          <div class="kz-collect-pill" :style="detCollectType ? theme.s.btnTonal : theme.s.btnPrimary" @click="onCycleCollect">
            <text class="kz-collect-t" :style="detCollectType ? theme.s.btnTonalText : theme.s.btnPrimaryText" @click="onCycleCollect">{{ detCollectLabel }}</text>
          </div>
        </div>
        <div class="kz-det-meta">
          <image class="kz-det-cover" :src="detAnime.cover || ic.logo" resize="cover"></image>
          <div class="kz-det-info">
            <text class="kz-det-title" :style="theme.s.text">{{ detAnime.nameCn || detAnime.name }}</text>
            <text class="kz-det-sub" :style="theme.s.textDim">{{ detMetaLine }}</text>
            <text v-if="detTagsLine" class="kz-det-tags" :style="theme.s.accentText">{{ detTagsLine }}</text>
          </div>
        </div>
        <scroller class="kz-det-desc-scroll">
          <text class="kz-det-desc" :style="theme.s.textDim">{{ detAnime.summary || '暂无简介' }}</text>
        </scroller>
      </div>

      <div class="kz-det-right" :style="L.detailRight">
        <div class="kz-det-sources" :style="{ borderBottomColor: theme.border }">
          <scroller class="kz-chip-scroll" scroll-direction="horizontal">
            <div class="kz-chip-row">
              <div
                v-for="(src, sIdx) in detSources"
                :key="src.key"
                class="kz-chip"
                :style="detSrcIdx === sIdx ? theme.s.chipOn : theme.s.chip"
                @click="onPickDetSource(sIdx)"
              >
                <text class="kz-chip-t" :style="detSrcIdx === sIdx ? theme.s.chipTextOn : theme.s.chipText" @click="onPickDetSource(sIdx)">{{ src.speedText ? (src.label + ' ' + src.speedText) : src.label }}</text>
              </div>
              <div v-if="detRoads.length > 1" class="kz-chip-row">
                <div v-for="(rd, rIdx) in detRoads" :key="rd.name" class="kz-chip" :style="detRoadIdx === rIdx ? theme.s.chipOn : theme.s.chip" @click="onPickDetRoad(rIdx)">
                  <text class="kz-chip-t" :style="detRoadIdx === rIdx ? theme.s.chipTextOn : theme.s.chipText" @click="onPickDetRoad(rIdx)">{{ rd.speedText ? (rd.name + ' ' + rd.speedText) : rd.name }}</text>
                </div>
              </div>
            </div>
          </scroller>
          <div class="kz-top-act" :style="theme.s.btnTonal" @click="onSpeedTestSources">
            <text class="kz-top-act-t" :style="theme.s.btnTonalText" @click="onSpeedTestSources">{{ detSpeedTesting ? '测速中…' : '测速' }}</text>
          </div>
          <div class="kz-top-act" :style="theme.s.btnMuted" @click="onMatchAllRules(true)">
            <text class="kz-top-act-t" :style="theme.s.text" @click="onMatchAllRules(true)">{{ detMatching ? '匹配中…' : '重搜源' }}</text>
          </div>
        </div>

        <scroller class="kz-scroll" :style="L.detailRightBody">
          <div v-if="detStateText" class="kz-state-row" :style="{ width: L.detailRight.width }">
            <text class="kz-state-t" :style="theme.s.textDim">{{ detStateText }}</text>
          </div>
          <div class="kz-ep-grid">
            <div
              v-for="(ep, eIdx) in detEpisodes"
              :key="ep.url + '_' + eIdx"
              class="kz-ep-btn"
              :style="st(L.epBtn, theme.s.card)"
              @click="onPlayEpisode(eIdx)"
            >
              <text class="kz-ep-btn-t" :style="theme.s.text" @click="onPlayEpisode(eIdx)">{{ ep.name }}</text>
            </div>
          </div>
        </scroller>
      </div>
    </div>

    <!-- ==================== 3. 播放态：三列 KMS Overlay ==================== -->
    <div v-if="mode === 'play'" class="kz-body" :style="L.body">
      <!-- 左列：信息 + 进度条 + 播控 + 快捷按钮 -->
      <div class="kz-pleft" :style="st(L.playLeft, theme.s.playSide)">
        <div class="kz-pleft-info" :style="L.playInfo">
          <div class="kz-pinfo-top">
            <div class="kz-pback" :style="st(L.pback, theme.s.btnMuted)" @click="onBackFromPlay">
              <image class="kz-pback-ic" :src="ic.back" @click="onBackFromPlay"></image>
            </div>
            <div class="kz-pbadge" :style="theme.s.badge" @click="onSwitchPlayRight('sources')">
              <text class="kz-pbadge-t" :style="theme.s.badgeText" @click="onSwitchPlayRight('sources')">{{ playRuleName }}</text>
            </div>
          </div>
          <div class="kz-ptitle-box">
            <text class="kz-ptitle" :style="theme.s.text">{{ playTitle }}</text>
          </div>
          <text class="kz-pnote" :style="theme.s.textDim">{{ playEpName }}</text>
        </div>

        <div class="kz-pbar" :style="L.playBar">
          <text class="kz-ptime" :style="theme.s.textDim">{{ playPosText }}</text>
          <seekbar
            class="kz-seekbar"
            :min="0"
            :max="seekBarMax"
            :step="1"
            :value="seekBarValue"
            :activeColor="theme.primary"
            :backgroundColor="theme.trackBg"
            :handleColor="theme.primary"
            :handleInnerColor="theme.primary"
            :trackSize="4"
            :handleSize="12"
            @changing="onSeekChanging"
            @change="onSeekChange"
          ></seekbar>
          <text class="kz-ptime" :style="theme.s.textDim">{{ playDurText }}</text>
        </div>

        <div class="kz-pctrl" :style="L.playCtrl">
          <div class="kz-pctrl-btn" :style="theme.s.btnMuted" @click="onPrevEpisode">
            <image class="kz-pctrl-ic" :src="ic.prev" @click="onPrevEpisode"></image>
          </div>
          <div class="kz-pctrl-btn" :style="theme.s.btnMuted" @click="onSeekStep(-10000)">
            <text class="kz-pctrl-t" :style="theme.s.text" @click="onSeekStep(-10000)">-10s</text>
          </div>
          <div class="kz-pctrl-btn" :style="theme.s.btnTonal" @click="onTogglePlayPause">
            <image class="kz-pctrl-ic" :src="play.state === 'playing' ? ic.pause : ic.play" @click="onTogglePlayPause"></image>
          </div>
          <div class="kz-pctrl-btn" :style="theme.s.btnMuted" @click="onSeekStep(10000)">
            <text class="kz-pctrl-t" :style="theme.s.text" @click="onSeekStep(10000)">+10s</text>
          </div>
          <div class="kz-pctrl-btn-last" :style="theme.s.btnMuted" @click="onNextEpisode">
            <image class="kz-pctrl-ic" :src="ic.next" @click="onNextEpisode"></image>
          </div>
        </div>

        <div class="kz-pbtns" :style="L.playBtns">
          <div class="kz-pact-btn" :style="detCollectType ? theme.s.btnTonal : theme.s.btnMuted" @click="onCycleCollect">
            <text class="kz-pact-t" :style="detCollectType ? theme.s.btnTonalText : theme.s.text" @click="onCycleCollect">{{ detCollectType ? '已追番' : '追番' }}</text>
          </div>
          <div class="kz-pact-btn-last" :style="theme.s.btnMuted" @click="onRecoverPlayer">
            <text class="kz-pact-t" :style="theme.s.text" @click="onRecoverPlayer">重载</text>
          </div>
        </div>
      </div>

      <!-- 中列：透明视频洞（KMS overlay Esmart1-win0） -->
      <div class="kz-pmid" :style="L.playMid">
        <div v-if="(play.state === 'playing' || play.state === 'paused') && !playWaitingFrame" class="kz-hole" :style="L.video" @click="onTogglePlayPause"></div>
        <div v-else class="kz-play-idle" :style="L.video">
          <div class="kz-pl-load">
            <div class="kz-pl-bar-bg">
              <div class="kz-pl-bar-fg" :style="theme.s.btnPrimary"></div>
            </div>
            <text class="kz-pl-txt" :style="theme.s.text">{{ playStatusText }}</text>
          </div>
        </div>
      </div>

      <!-- 右列：选集 / 换源 / 弹幕 -->
      <div class="kz-pright" :style="st(L.playRight, theme.s.playSide)">
        <div class="kz-rtabs" :style="st(L.rightTabs, { borderBottomColor: theme.border })">
          <div class="kz-rtab" :style="playRightTab === 'eps' ? theme.s.tabOn : theme.s.tab" @click="onSwitchPlayRight('eps')">
            <text class="kz-rtab-t" :style="playRightTab === 'eps' ? theme.s.tabTextOn : theme.s.tabText" @click="onSwitchPlayRight('eps')">选集</text>
          </div>
          <div class="kz-rtab" :style="playRightTab === 'sources' ? theme.s.tabOn : theme.s.tab" @click="onSwitchPlayRight('sources')">
            <text class="kz-rtab-t" :style="playRightTab === 'sources' ? theme.s.tabTextOn : theme.s.tabText" @click="onSwitchPlayRight('sources')">换源</text>
          </div>
          <div class="kz-rtab" :style="playRightTab === 'info' ? theme.s.tabOn : theme.s.tab" @click="onSwitchPlayRight('info')">
            <text class="kz-rtab-t" :style="playRightTab === 'info' ? theme.s.tabTextOn : theme.s.tabText" @click="onSwitchPlayRight('info')">信息</text>
          </div>
        </div>
        <div class="kz-rbody" :style="L.rightBody">
          <scroller class="kz-rscroll" :style="L.rightScroll">
            <div v-if="playRightTab === 'eps'" class="kz-rpad">
              <div class="kz-r-ep-grid">
                <div v-for="(ep, eIdx) in detEpisodes" :key="ep.url + '_' + eIdx" class="kz-r-ep" :style="playEpIdx === eIdx ? theme.s.chipOn : theme.s.card" @click="onPlayEpisode(eIdx)">
                  <text class="kz-r-ep-t" :style="playEpIdx === eIdx ? theme.s.chipTextOn : theme.s.text" @click="onPlayEpisode(eIdx)">{{ ep.name }}</text>
                </div>
              </div>
            </div>
            <div v-if="playRightTab === 'sources'" class="kz-rpad">
              <div class="kz-r-src-card" :style="theme.s.btnTonal" @click="onSpeedTestSources">
                <text class="kz-r-src-t" :style="theme.s.btnTonalText" @click="onSpeedTestSources">{{ detSpeedTesting ? '正在测速排序…' : '测速并按速度排序' }}</text>
                <text class="kz-r-src-sub" :style="theme.s.textDim" @click="onSpeedTestSources">测试各源与线路下载速度（从高到低）</text>
              </div>
              <div v-if="detRoads.length > 1" class="kz-r-ep-grid">
                <div v-for="(rd, rIdx) in detRoads" :key="rd.name + '_' + rIdx" class="kz-r-ep" :style="detRoadIdx === rIdx ? theme.s.chipOn : theme.s.card" @click="onSwitchRoadInPlay(rIdx)">
                  <text class="kz-r-ep-t" :style="detRoadIdx === rIdx ? theme.s.chipTextOn : theme.s.text" @click="onSwitchRoadInPlay(rIdx)">{{ rd.speedText ? (rd.name + ' ' + rd.speedText) : rd.name }}</text>
                </div>
              </div>
              <div v-for="(src, sIdx) in detSources" :key="src.key" class="kz-r-src-card" :style="detSrcIdx === sIdx ? theme.s.chipOn : theme.s.card" @click="onSwitchSourceInPlay(sIdx)">
                <text class="kz-r-src-t" :style="detSrcIdx === sIdx ? theme.s.chipTextOn : theme.s.text" @click="onSwitchSourceInPlay(sIdx)">{{ src.speedText ? (src.label + ' · ' + src.speedText) : src.label }}</text>
                <text class="kz-r-src-sub" :style="theme.s.textDim" @click="onSwitchSourceInPlay(sIdx)">{{ src.roads ? src.roads.length + ' 条线路' : '点击解析' }}{{ src.latencyMs ? (' · ' + src.latencyMs + 'ms') : '' }}</text>
              </div>
            </div>
            <div v-if="playRightTab === 'info'" class="kz-rpad">
              <text class="kz-r-src-t" :style="theme.s.text">{{ playTitle }}</text>
              <text class="kz-r-src-sub" :style="theme.s.textDim">状态：{{ play.state }} · {{ playStatusText }}</text>
              <text class="kz-r-src-sub" :style="theme.s.textDim">源：{{ playRuleName }}</text>
            </div>
          </scroller>
        </div>
      </div>
    </div>

    <!-- 首次使用 / 手动检测可用流弹窗 -->
    <div v-if="showProbeModal" class="kz-modal-mask" :style="L.page">
      <div class="kz-modal-card" :style="theme.s.card">
        <text class="kz-modal-title" :style="theme.s.text">{{ probeModalTitle }}</text>
        <text class="kz-modal-sub" :style="theme.s.textDim">{{ probeModalProgress || ruleProbeNote || '正在检测各流可用性、连接延迟与连接速率…' }}</text>
        <scroller v-if="probeModalItems.length" class="kz-modal-list">
          <div v-for="it in probeModalItems" :key="it.name" class="kz-modal-row">
            <text class="kz-modal-name" :style="it.enabled ? theme.s.text : theme.s.textDim">{{ it.name }}</text>
            <text class="kz-modal-stat" :style="it.enabled ? theme.s.btnTonalText : theme.s.textDim">{{ it.probeReason || (it.enabled ? '可用' : '不可用') }}</text>
          </div>
        </scroller>
        <div class="kz-modal-actions">
          <div v-if="!ruleProbing" class="kz-modal-btn" :style="theme.s.btnPrimary" @click="onCloseProbeModal">
            <text class="kz-modal-btn-t" :style="theme.s.btnPrimaryText" @click="onCloseProbeModal">确定</text>
          </div>
          <div v-else class="kz-modal-btn" :style="theme.s.btnMuted" @click="onCloseProbeModal">
            <text class="kz-modal-btn-t" :style="theme.s.textDim" @click="onCloseProbeModal">后台检测</text>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script>
import icLogo from '../../assets/icons/logo.png';
import icBack from '../../assets/icons/back.png';
import icPlay from '../../assets/icons/play.png';
import icPause from '../../assets/icons/pause.png';
import icPrev from '../../assets/icons/prev.png';
import icNext from '../../assets/icons/next.png';

import { ensureProfile, currentProfile, playVideoRectsFor } from '../../services/device_profile.js';
import { layoutFor, layoutStyles } from '../../services/layout.js';
import { keepScreenOn, keepScreenOff } from '../../services/screen.js';
import { input as imeInput } from '../../services/input.js';
import { encodeQr, rowRuns } from '../../services/qrcode.js';
import { APP_VERSION, REPO_URL, checkUpdate, installLocalAmr } from '../../services/updater.js';
import {
  openSession, pause, resume, seek, stop, release, status, recover,
  setVideoRect, loadPlayerImpl
} from '../../services/player.js';
import { KEYS, getString, setString } from '../../services/storage.js';
import {
  THEME_COLORS, THEME_MODES, buildTheme
} from '../../services/kazumi/theme.js';
import {
  WEEKDAYS, POPULAR_TAGS, todayWeekday, seasonRange,
  fetchCalendar, fetchPopular, fetchSubjectDetail, fetchSubjectEpisodes, searchBangumi
} from '../../services/kazumi/bangumi.js';
import {
  loadRules, saveRules, fetchRuleShopIndex, fetchRuleJson,
  searchByRule, fetchChaptersByRule, resolveEpisodeStream,
  probeAllRulesAvailability, measureStreamSpeed, sortRulesByPerformance
} from '../../services/kazumi/rules.js';
import {
  COLLECT_TYPES, DEFAULT_SETTINGS, BUFFER_SEC_OPTIONS,
  loadSettings, saveSettings,
  loadCollects, saveCollects, upsertCollect,
  loadHistory, saveHistory, pushHistory,
  loadSearchHistory, saveSearchHistory, pushSearchHistory,
  formatTimeAgo
} from '../../services/kazumi/library.js';

function fmtClock(ms) {
  const sec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return (m < 10 ? '0' + m : String(m)) + ':' + (s < 10 ? '0' + s : String(s));
}

export default {
  data() {
    const prof = currentProfile();
    const layout = layoutFor(prof.logical.width, prof.logical.height);
    const L = layoutStyles(layout);
    const theme = buildTheme(DEFAULT_SETTINGS.themeColor, DEFAULT_SETTINGS.themeMode);
    return {
      ic: { logo: icLogo, back: icBack, play: icPlay, pause: icPause, prev: icPrev, next: icNext },
      profile: prof,
      L: L,
      theme: theme,
      appVersion: APP_VERSION,
      mode: 'browse',
      tab: 'calendar',
      navTabs: [
        { id: 'calendar', label: '时间表' },
        { id: 'popular', label: '推荐' },
        { id: 'search', label: '搜索' },
        { id: 'library', label: '追番' },
        { id: 'mine', label: '我的' }
      ],
      settings: Object.assign({}, DEFAULT_SETTINGS),
      weekdays: WEEKDAYS,
      calDay: todayWeekday(),
      seasonOffset: 0,
      calDays: [[], [], [], [], [], [], []],
      calLoading: false,
      calError: '',
      popularTags: POPULAR_TAGS,
      popTag: '',
      popItems: [],
      popOffset: 0,
      popHasMore: true,
      popLoading: false,
      popError: '',
      searchKw: '',
      searchMode: 'rules',
      searchLoading: false,
      searchError: '',
      searchHistory: [],
      searchRuleHits: [],
      searchBgmHits: [],
      libSub: 'collect',
      collects: [],
      historyRaw: [],
      mineSub: 'settings',
      rules: [],
      ruleSyncing: false,
      ruleSyncNote: '',
      ruleProbing: false,
      ruleProbeNote: '',
      showProbeModal: false,
      probeModalTitle: '首次使用，检测可用流',
      probeModalProgress: '',
      probeModalItems: [],
      updStatusText: '',
      aboutQrRows: [],
      detAnime: {},
      detSources: [],
      detRoads: [],
      detEpisodes: [],
      detSrcIdx: 0,
      detRoadIdx: 0,
      detMatching: false,
      detSpeedTesting: false,
      detStateText: '',
      playRightTab: 'eps',
      playEpIdx: 0,
      playEpName: '',
      playRuleName: '',
      playStatusText: '准备播放…',
      playWaitingFrame: false,
      play: { state: 'idle', positionMs: 0, durationMs: 0, frames: 0, videoWidth: 1280, videoHeight: 720 },
      seekBarMax: 1000,
      seekingVal: -1
    };
  },
  computed: {
    playing() {
      return this.mode === 'play' && (this.play.state === 'playing' || this.play.state === 'paused');
    },
    seasonLabel() {
      return seasonRange(this.seasonOffset).label;
    },
    activeAnimeList() {
      if (this.tab === 'calendar') return this.calDays[this.calDay - 1] || [];
      if (this.tab === 'popular') return this.popItems;
      return [];
    },
    browseStateText() {
      if (this.tab === 'calendar') {
        if (this.calLoading) return '正在加载放送时间表…';
        if (this.calError) return this.calError;
        if (!this.activeAnimeList.length) return '当天暂无放送番剧';
        return '';
      }
      if (this.tab === 'popular') {
        if (this.popLoading && !this.popItems.length) return '正在加载推荐番剧…';
        if (this.popError && !this.popItems.length) return this.popError;
        if (!this.popLoading && !this.popItems.length) return '暂无推荐番剧';
        return '';
      }
      return '';
    },
    searchStatusText() {
      if (this.searchLoading) return '正在搜索…';
      if (this.searchError) return this.searchError;
      if (this.searchKw && this.searchMode === 'rules' && !this.searchRuleHits.length) return '未在已启用规则源中找到结果';
      if (this.searchKw && this.searchMode === 'bgm' && !this.searchBgmHits.length) return 'Bangumi 未找到相关番剧';
      return '';
    },
    historyList() {
      return this.historyRaw.map((h) => Object.assign({}, h, {
        posText: (h.positionMs > 0 ? fmtClock(h.positionMs) : '刚开始') + (h.at ? ' · ' + formatTimeAgo(h.at) : '')
      }));
    },
    bufferSecLabel() {
      const s = Number(this.settings.bufferSec) || 0;
      return s > 0 ? (s + ' 秒') : '关闭';
    },
    detCollectType() {
      const id = Number(this.detAnime && this.detAnime.id);
      if (!id) return '';
      const hit = this.collects.find((x) => x.id === id);
      return hit ? hit.collectType : '';
    },
    detCollectLabel() {
      const t = this.detCollectType;
      if (!t) return '追番';
      const found = COLLECT_TYPES.find((x) => x.id === t);
      return found ? found.label : '在看';
    },
    detMetaLine() {
      const a = this.detAnime || {};
      const parts = [];
      if (a.airDate) parts.push(a.airDate);
      if (a.score) parts.push('★ ' + a.score);
      if (a.rank) parts.push('#' + a.rank);
      return parts.join(' · ') || '番剧详情';
    },
    detTagsLine() {
      const tags = (this.detAnime && Array.isArray(this.detAnime.tags)) ? this.detAnime.tags : [];
      return tags.slice(0, 5).join(' / ');
    },
    detCurrentSource() {
      return this.detSources[this.detSrcIdx] || null;
    },
    playTitle() {
      return (this.detAnime && (this.detAnime.nameCn || this.detAnime.name)) || '番剧播放';
    },
    playPosText() {
      return fmtClock(this.play.positionMs);
    },
    playDurText() {
      return fmtClock(this.play.durationMs);
    },
    seekBarValue() {
      if (this.seekingVal >= 0) return this.seekingVal;
      const dur = Number(this.play.durationMs) || 0;
      if (!(dur > 0)) return 0;
      return Math.max(0, Math.min(this.seekBarMax, Math.round((this.play.positionMs / dur) * this.seekBarMax)));
    }
  },
  mounted() {
    this.initApp();
  },
  beforeDestroy() {
    this._playGen = (this._playGen || 0) + 1;
    this.teardownPlay(true);
    if (typeof globalThis !== 'undefined') globalThis.__kazumiOnHide = null;
  },
  methods: {
    st(a, b) {
      return Object.assign({}, a || {}, b || {});
    },
    collectLabel(type) {
      const found = COLLECT_TYPES.find((x) => x.id === type);
      return found ? found.label : '在看';
    },
    async initApp() {
      if (typeof globalThis !== 'undefined') {
        globalThis.__kazumiOnHide = () => this.onAppHide();
      }
      const prof = await ensureProfile();
      if (prof && prof.logical) {
        this.profile = prof;
        this.L = layoutStyles(layoutFor(prof.logical.width, prof.logical.height));
      }
      this.settings = await loadSettings();
      this.theme = buildTheme(this.settings.themeColor, this.settings.themeMode);
      this.collects = await loadCollects();
      this.historyRaw = await loadHistory();
      this.searchHistory = await loadSearchHistory();
      this.rules = sortRulesByPerformance(await loadRules());
      loadPlayerImpl();
      const qr = encodeQr(REPO_URL);
      if (qr && qr.grid) this.aboutQrRows = rowRuns(qr.grid);
      this.loadCalendar();
      const probed = await getString(KEYS.ruleProbeDone, '');
      if (!probed) {
        this.probeModalTitle = '首次使用，检测可用流';
        this.probeModalProgress = '正在检测各流可用性、连接延迟与连接速率…';
        this.probeModalItems = [];
        this.showProbeModal = true;
        setTimeout(() => this.runRuleAvailabilityCheck(false), 250);
      }
    },
    onAppHide() {
      if (this.mode === 'play') {
        this._playGen = (this._playGen || 0) + 1;
        this.teardownPlay(false);
      }
    },
    onSwitchTab(id) {
      this.tab = id;
      if (id === 'calendar' && !this.activeAnimeList.length && !this.calLoading) this.loadCalendar();
      if (id === 'popular' && !this.popItems.length && !this.popLoading) this.loadPopular(true);
    },
    onPickWeekday(dayId) {
      this.calDay = dayId;
    },
    onCycleSeason() {
      this.seasonOffset = this.seasonOffset <= -3 ? 0 : this.seasonOffset - 1;
      this.loadCalendar();
    },
    onRefreshCurrent() {
      if (this.tab === 'calendar') this.loadCalendar();
      else if (this.tab === 'popular') this.loadPopular(true);
    },
    async loadCalendar() {
      this.calLoading = true;
      this.calError = '';
      const r = await fetchCalendar({
        bangumiAccel: this.settings.bangumiAccel,
        imageAccel: this.settings.imageAccel,
        season: seasonRange(this.seasonOffset)
      });
      this.calLoading = false;
      if (r.ok) this.calDays = r.days;
      else this.calError = r.message || '时间表加载失败';
    },
    onPickPopTag(tagId) {
      this.popTag = tagId;
      this.loadPopular(true);
    },
    onLoadMorePopular() {
      this.loadPopular(false);
    },
    async loadPopular(reset) {
      if (this.popLoading) return;
      if (reset) {
        this.popOffset = 0;
        this.popItems = [];
        this.popHasMore = true;
      }
      this.popLoading = true;
      this.popError = '';
      const r = await fetchPopular({
        tag: this.popTag,
        limit: 20,
        offset: this.popOffset,
        imageAccel: this.settings.imageAccel
      });
      this.popLoading = false;
      if (r.ok) {
        this.popItems = reset ? r.items : this.popItems.concat(r.items);
        this.popOffset += r.items.length;
        this.popHasMore = !r.noMore;
      } else {
        this.popError = r.message || '推荐番剧加载失败';
      }
    },
    async onOpenSearchInput() {
      const res = await imeInput.open({ value: this.searchKw, placeholder: '输入番剧名称或关键词' });
      if (!res || !res.confirmed) return;
      const kw = String(res.text || '').trim();
      if (!kw) return;
      this.searchKw = kw;
      this.runSearch(kw);
    },
    onToggleSearchMode() {
      this.searchMode = this.searchMode === 'rules' ? 'bgm' : 'rules';
      if (this.searchKw) this.runSearch(this.searchKw);
    },
    onPickSearchWord(kw) {
      this.searchKw = kw;
      this.runSearch(kw);
    },
    onClearSearchHistory() {
      this.searchHistory = [];
      saveSearchHistory([]);
    },
    async runSearch(kw) {
      this.searchHistory = pushSearchHistory(this.searchHistory, kw);
      saveSearchHistory(this.searchHistory);
      this.searchLoading = true;
      this.searchError = '';
      this.searchRuleHits = [];
      this.searchBgmHits = [];
      if (this.searchMode === 'bgm') {
        const r = await searchBangumi(kw, { bangumiAccel: this.settings.bangumiAccel, imageAccel: this.settings.imageAccel });
        this.searchLoading = false;
        if (r.ok) this.searchBgmHits = r.items;
        else this.searchError = r.message || 'Bangumi 搜索失败';
        return;
      }
      const enabled = this.rules.filter((x) => x.enabled !== false);
      await Promise.all(enabled.map(async (rule) => {
        const res = await searchByRule(rule, kw);
        if (res && res.ok && Array.isArray(res.items)) {
          for (let i = 0; i < res.items.length; i++) {
            const it = res.items[i];
            this.searchRuleHits.push({
              key: rule.name + '::' + it.src,
              ruleName: rule.name,
              rule: rule,
              name: it.name,
              src: it.src
            });
          }
        }
      }));
      this.searchLoading = false;
    },
    onSwitchLibSub(sub) {
      this.libSub = sub;
    },
    onClearHistory() {
      this.historyRaw = [];
      saveHistory([]);
    },
    onSwitchMineSub(sub) {
      this.mineSub = sub;
    },
    saveAndApplySettings(next) {
      this.settings = Object.assign({}, this.settings, next);
      this.theme = buildTheme(this.settings.themeColor, this.settings.themeMode);
      saveSettings(this.settings);
    },
    onCycleThemeColor() {
      const idx = THEME_COLORS.findIndex((c) => c.id === this.settings.themeColor);
      const next = THEME_COLORS[(idx + 1) % THEME_COLORS.length];
      this.saveAndApplySettings({ themeColor: next.id });
    },
    onCycleThemeMode() {
      const idx = THEME_MODES.findIndex((m) => m.id === this.settings.themeMode);
      const next = THEME_MODES[(idx + 1) % THEME_MODES.length];
      this.saveAndApplySettings({ themeMode: next.id });
    },
    onToggleAutoNext() {
      this.saveAndApplySettings({ autoNextEp: !this.settings.autoNextEp });
    },
    onCycleBangumiAccel() {
      this.saveAndApplySettings({ bangumiAccel: this.settings.bangumiAccel === 'direct' ? 'mirror' : 'direct' });
    },
    onCycleBufferSec() {
      const cur = Number(this.settings.bufferSec) || 0;
      const idx = BUFFER_SEC_OPTIONS.indexOf(cur);
      const next = BUFFER_SEC_OPTIONS[(idx + 1) % BUFFER_SEC_OPTIONS.length];
      this.saveAndApplySettings({ bufferSec: next });
    },
    onToggleRuleEnabled(name) {
      this.rules = this.rules.map((r) => (r.name === name ? Object.assign({}, r, { enabled: r.enabled === false }) : r));
      saveRules(this.rules);
    },
    onCloseProbeModal() {
      this.showProbeModal = false;
    },
    onProbeRulesAvailability() {
      this.probeModalTitle = '检测可用流';
      this.probeModalProgress = '正在检测各流可用性、连接延迟与连接速率…';
      this.probeModalItems = [];
      this.showProbeModal = true;
      this.runRuleAvailabilityCheck(true);
    },
    async runRuleAvailabilityCheck(manual) {
      if (this.ruleProbing || !this.rules.length) return;
      this.ruleProbing = true;
      this.probeModalTitle = manual ? '检测可用流' : '首次使用，检测可用流';
      this.probeModalProgress = '正在检测 0/' + this.rules.length + '（可用性 / 延迟 / 速率）…';
      this.probeModalItems = [];
      this.ruleProbeNote = this.probeModalProgress;
      try {
        const res = await probeAllRulesAvailability(this.rules, {
          keyword: '葬送的芙莉莲',
          onProgress: (done, total, rule) => {
            this.probeModalProgress = '正在检测 ' + done + '/' + total + '：' + (rule ? rule.name : '') + '…';
            this.ruleProbeNote = this.probeModalProgress;
            if (rule) {
              this.probeModalItems = sortRulesByPerformance(this.probeModalItems.concat([rule]));
            }
          }
        });
        if (res && Array.isArray(res.rules)) {
          this.rules = res.rules;
          this.probeModalItems = res.rules.slice();
          await saveRules(this.rules);
          await setString(KEYS.ruleProbeDone, '1');
          const summary = '检测完成：' + res.availableCount + '/' + res.totalCount + ' 个流可用，已按速率与延迟排序';
          this.probeModalProgress = summary;
          this.ruleProbeNote = summary;
        }
      } catch (e) {
        this.probeModalProgress = '可用流检测失败，请稍后重试';
        this.ruleProbeNote = '可用性检测失败';
      }
      this.ruleProbing = false;
    },
    async onSyncRuleShop() {
      if (this.ruleSyncing) return;
      this.ruleSyncing = true;
      this.ruleSyncNote = '正在拉取规则索引…';
      const idx = await fetchRuleShopIndex(this.settings.rulesMirror);
      if (!idx.ok || !idx.items.length) {
        this.ruleSyncing = false;
        this.ruleSyncNote = idx.message || '规则仓库拉取失败';
        return;
      }
      const list = this.rules.slice();
      let added = 0;
      for (let i = 0; i < idx.items.length && i < 12; i++) {
        const entry = idx.items[i];
        const r = await fetchRuleJson(entry.name, this.settings.rulesMirror);
        if (r.ok && r.rule) {
          const pos = list.findIndex((x) => x.name === r.rule.name);
          if (pos >= 0) list[pos] = Object.assign({}, r.rule, { enabled: list[pos].enabled !== false });
          else { list.push(r.rule); added += 1; }
        }
      }
      this.rules = list;
      saveRules(this.rules);
      this.ruleSyncing = false;
      this.ruleSyncNote = '同步完成，新增 ' + added + ' 条，共 ' + list.length + ' 条规则';
    },
    async onCheckAppUpdate() {
      this.updStatusText = '检查中…';
      const r = await checkUpdate();
      if (!r || !r.ok) {
        this.updStatusText = (r && r.message) || '检查更新失败';
        return;
      }
      if (!r.hasUpdate) {
        this.updStatusText = '已是最新版 v' + APP_VERSION;
        return;
      }
      this.updStatusText = '发现新版本 ' + r.tag + '，正在安装…';
      if (r.downloadUrl) await installLocalAmr(r.downloadUrl);
    },
    onCycleCollect() {
      if (!this.detAnime || !this.detAnime.id) return;
      const order = ['', 'watching', 'wish', 'watched', 'on_hold', 'dropped'];
      const cur = this.detCollectType || '';
      const next = order[(order.indexOf(cur) + 1) % order.length];
      this.collects = upsertCollect(this.collects, this.detAnime, next || 'none');
      saveCollects(this.collects);
    },
    syncDetLists() {
      const s = this.detSources[this.detSrcIdx] || null;
      const roads = (s && Array.isArray(s.roads)) ? s.roads : [];
      this.detRoads = roads;
      const r = roads[this.detRoadIdx] || roads[0] || null;
      this.detEpisodes = (r && Array.isArray(r.episodes)) ? r.episodes : [];
    },
    onOpenDetail(anime) {
      if (!anime) return;
      this.detAnime = Object.assign({}, anime);
      this.detSources = [];
      this.detRoads = [];
      this.detEpisodes = [];
      this.detSrcIdx = 0;
      this.detRoadIdx = 0;
      this.detStateText = '正在匹配播放源…';
      this.mode = 'detail';
      if (anime.id > 0 && !anime.summary) {
        fetchSubjectDetail(anime.id, { bangumiAccel: this.settings.bangumiAccel, imageAccel: this.settings.imageAccel }).then((d) => {
          if (d && d.ok && d.item && this.detAnime.id === d.item.id) {
            this.detAnime = Object.assign({}, this.detAnime, d.item);
          }
        });
      }
      this.onMatchAllRules(false);
    },
    async onOpenRuleHit(hit) {
      if (!hit || !hit.rule) return;
      this.detAnime = {
        id: 0,
        name: hit.name,
        nameCn: hit.name,
        cover: '',
        summary: '来自规则源：' + hit.ruleName,
        score: 0,
        tags: []
      };
      this.detSources = [{
        key: hit.key,
        label: hit.ruleName + ' · ' + hit.name,
        rule: hit.rule,
        src: hit.src,
        roads: null
      }];
      this.detSrcIdx = 0;
      this.detRoadIdx = 0;
      this.mode = 'detail';
      await this.ensureSourceChapters(0);
    },
    async onResumeHistory(h) {
      if (!h) return;
      const rule = this.rules.find((x) => x.name === h.ruleName) || this.rules[0];
      if (!rule) return;
      this.detAnime = {
        id: h.subjectId || 0,
        name: h.name,
        nameCn: h.nameCn || h.name,
        cover: h.cover || '',
        summary: '',
        tags: []
      };
      this.detSources = [{
        key: rule.name + '::' + h.sourceSrc,
        label: rule.name,
        rule: rule,
        src: h.sourceSrc,
        roads: null
      }];
      this.detSrcIdx = 0;
      this.detRoadIdx = h.roadIdx || 0;
      this.mode = 'detail';
      await this.ensureSourceChapters(0);
      if (this.detEpisodes[h.epIdx]) {
        this.startPlayEpisode(h.epIdx, h.positionMs || 0);
      }
    },
    async onMatchAllRules(force) {
      if (this.detMatching) return;
      const kw = String((this.detAnime && (this.detAnime.nameCn || this.detAnime.name)) || '').trim();
      if (!kw) return;
      if (!force && this.detSources.length) return;
      this.detMatching = true;
      this.detSources = [];
      this.detRoads = [];
      this.detEpisodes = [];
      this.detSrcIdx = 0;
      this.detRoadIdx = 0;
      this.detStateText = '正在聚合搜索播放源…';
      const enabled = this.rules.filter((x) => x.enabled !== false);
      const shortKw = kw.replace(/第[一二三四五六七八九十0-9]+[季期部赛段].*$/, '').replace(/[，,。！!？?&]+/g, ' ').trim();
      const parts = shortKw.split(/\s+/).filter((x) => x.length >= 2);
      const altKw = parts.length > 1 ? parts[parts.length - 1] : '';
      let firstLoaded = false;
      await Promise.all(enabled.map(async (rule) => {
        let res = await searchByRule(rule, kw);
        if ((!res || !res.ok || !res.items || !res.items.length) && shortKw && shortKw !== kw) {
          res = await searchByRule(rule, shortKw);
        }
        if ((!res || !res.ok || !res.items || !res.items.length) && altKw && altKw !== shortKw) {
          res = await searchByRule(rule, altKw);
        }
        if (res && res.ok && Array.isArray(res.items) && res.items.length) {
          const best = res.items[0];
          this.detSources.push({
            key: rule.name + '::' + best.src,
            label: rule.name,
            rule: rule,
            src: best.src,
            roads: null,
            speedKBps: rule.speedKBps || 0,
            latencyMs: rule.latencyMs || 0,
            speedText: rule.speedText || ''
          });
          if (!firstLoaded) {
            firstLoaded = true;
            this.ensureSourceChapters(0, true);
          }
        }
      }));
      this.detMatching = false;
      if (this.detSources.length > 0) {
        this.detSources.sort((a, b) => {
          const ds = (b.speedKBps || 0) - (a.speedKBps || 0);
          if (ds !== 0) return ds;
          const al = a.latencyMs > 0 ? a.latencyMs : 999999;
          const bl = b.latencyMs > 0 ? b.latencyMs : 999999;
          return al - bl;
        });
        // 优先展示记录的连接速率最快、延迟最低的流
        this.detSrcIdx = 0;
        this.detRoadIdx = 0;
        this.ensureSourceChapters(0, false);
      } else {
        this.detStateText = '未匹配到可用播放源，可尝试在搜索页手动搜规则源';
      }
    },
    async onSpeedTestSources() {
      if (this.detSpeedTesting || !this.detSources.length) return;
      this.detSpeedTesting = true;
      const curSrcKey = this.detSources[this.detSrcIdx] && this.detSources[this.detSrcIdx].key;
      const curRoadName = this.detRoads[this.detRoadIdx] && this.detRoads[this.detRoadIdx].name;
      const epIdx = Math.max(0, this.playEpIdx || 0);
      try {
        await Promise.all(this.detSources.map(async (src) => {
          if (!Array.isArray(src.roads)) {
            const r = await fetchChaptersByRule(src.rule, src.src);
            src.roads = (r && r.ok && Array.isArray(r.roads)) ? r.roads : [];
          }
          let bestSpeed = 0;
          let bestLat = 0;
          let bestText = '';
          const roads = src.roads || [];
          const maxR = Math.min(3, roads.length);
          for (let ri = 0; ri < maxR; ri++) {
            const rd = roads[ri];
            const eps = (rd && rd.episodes) || [];
            const ep = eps[Math.min(epIdx, Math.max(0, eps.length - 1))];
            if (!ep || !ep.url) continue;
            const st = await resolveEpisodeStream(src.rule, ep.url);
            if (!st || !st.ok || !st.url) {
              rd.speedKBps = 0;
              rd.speedText = '不可用';
              continue;
            }
            const spd = await measureStreamSpeed(st.url, {
              'User-Agent': st.userAgent || '',
              Referer: st.referer || ''
            });
            rd.speedKBps = (spd && spd.speedKBps) || 0;
            rd.latencyMs = (spd && spd.latencyMs) || 0;
            rd.speedText = (spd && spd.speedText) || '超时';
            if (rd.speedKBps > bestSpeed) {
              bestSpeed = rd.speedKBps;
              bestLat = rd.latencyMs;
              bestText = rd.speedText;
            }
          }
          if (roads.length > 1) {
            roads.sort((a, b) => (b.speedKBps || 0) - (a.speedKBps || 0));
          }
          src.speedKBps = bestSpeed;
          src.latencyMs = bestLat;
          src.speedText = bestText || '超时';
        }));
        this.detSources = this.detSources.slice().sort((a, b) => (b.speedKBps || 0) - (a.speedKBps || 0));
        const newSrcIdx = this.detSources.findIndex((x) => x.key === curSrcKey);
        this.detSrcIdx = newSrcIdx >= 0 ? newSrcIdx : 0;
        this.syncDetLists();
        if (curRoadName && this.detRoads.length) {
          const newRoadIdx = this.detRoads.findIndex((x) => x.name === curRoadName);
          if (newRoadIdx >= 0) {
            this.detRoadIdx = newRoadIdx;
            this.syncDetLists();
          }
        }
      } catch (e) { /* 忽略 */ }
      this.detSpeedTesting = false;
    },
    async ensureSourceChapters(sIdx, autoFallback) {
      const src = this.detSources[sIdx];
      if (!src) return;
      if (Array.isArray(src.roads)) {
        this.syncDetLists();
        this.detStateText = this.detEpisodes.length ? '' : '该源暂无剧集列表';
        return;
      }
      this.detRoads = [];
      this.detEpisodes = [];
      this.detStateText = '正在解析选集列表…';
      const r = await fetchChaptersByRule(src.rule, src.src);
      if (this.detSrcIdx !== sIdx) return;
      const roads = (r && r.ok && Array.isArray(r.roads)) ? r.roads : [];
      src.roads = roads;
      this.detRoadIdx = 0;
      this.syncDetLists();
      if (!this.detEpisodes.length && autoFallback && sIdx + 1 < this.detSources.length) {
        this.detSrcIdx = sIdx + 1;
        this.ensureSourceChapters(sIdx + 1, true);
        return;
      }
      const errMsg = (r && r.message) || '未解析到剧集';
      this.detStateText = this.detEpisodes.length ? '' : (/curl#28|timeout/i.test(errMsg) ? '源站响应超时，请点击右上角「重搜源」或切换其他源' : errMsg);
    },
    onPickDetSource(sIdx) {
      this.detSrcIdx = sIdx;
      this.detRoadIdx = 0;
      this.ensureSourceChapters(sIdx, false);
    },
    onPickDetRoad(rIdx) {
      this.detRoadIdx = rIdx;
      this.syncDetLists();
    },
    onBackFromDetail() {
      this.mode = 'browse';
    },
    onPlayEpisode(eIdx) {
      this.startPlayEpisode(eIdx, 0);
    },
    async startPlayEpisode(eIdx, startMs) {
      const ep = this.detEpisodes[eIdx];
      const src = this.detCurrentSource;
      if (!ep || !src) return;
      const myGen = (this._playGen || 0) + 1;
      this._playGen = myGen;
      await this.teardownPlay(false);
      if (this._playGen !== myGen) return;
      this.mode = 'play';
      this.playEpIdx = eIdx;
      this.playEpName = ep.name || ('第' + (eIdx + 1) + '集');
      this.playRuleName = src.rule.name;
      this.playStatusText = '正在解析视频流…';
      this.playWaitingFrame = true;
      this._seekIssuedAt = 0;
      this._seekFramesBefore = 0;
      this.play = { state: 'loading', positionMs: startMs || 0, durationMs: 0, frames: 0, videoWidth: 1280, videoHeight: 720 };
      keepScreenOn();

      let res = await resolveEpisodeStream(src.rule, ep.url);
      if (this._playGen !== myGen || this.mode !== 'play') return;
      if ((!res || !res.ok || !res.url) && this.detRoads.length > 1) {
        for (let rIdx = 0; rIdx < this.detRoads.length; rIdx++) {
          if (rIdx === this.detRoadIdx) continue;
          const altEp = this.detRoads[rIdx] && this.detRoads[rIdx].episodes && this.detRoads[rIdx].episodes[eIdx];
          if (!altEp || !altEp.url) continue;
          this.playStatusText = '尝试切换线路 ' + (rIdx + 1) + '…';
          const altRes = await resolveEpisodeStream(src.rule, altEp.url);
          if (this._playGen !== myGen || this.mode !== 'play') return;
          if (altRes && altRes.ok && altRes.url) {
            this.detRoadIdx = rIdx;
            this.syncDetLists();
            res = altRes;
            break;
          }
        }
      }
      if (!res || !res.ok || !res.url) {
        this.play.state = 'error';
        this.playStatusText = (res && res.message) || '视频地址解析失败';
        return;
      }

      this.playStatusText = '正在启动硬件解码…';
      const rects = playVideoRectsFor(1280, 720, this.profile);
      const openRes = await openSession({
        input: res.url,
        startMs: startMs || 0,
        durationMs: res.durationMs || 0,
        audio: 1,
        transpose: this.profile.transpose,
        rect: rects.physical,
        userAgent: res.userAgent || (res.headers && (res.headers['User-Agent'] || res.headers['user-agent'])) || '',
        referer: res.referer || (res.headers && (res.headers.Referer || res.headers.referer)) || '',
        isLive: false,
        panelOffset: this.profile.panelOffset,
        planeId: this.profile.planeId,
        swScale: this.profile.swScale,
        bufScale: this.profile.bufScale,
        bufferMs: (Number(this.settings.bufferSec) || 0) * 1000
      });
      if (this._playGen !== myGen || this.mode !== 'play') {
        if (openRes && openRes.ok) await this.closeNativeSession(false);
        return;
      }
      if (!openRes || !openRes.ok) {
        this.play.state = 'error';
        this.playWaitingFrame = false;
        this.playStatusText = (openRes && openRes.error) || '播放器打开失败';
        return;
      }
      this.play.state = 'playing';
      this.play.durationMs = openRes.durationMs || res.durationMs || 0;
      this.playWaitingFrame = true;
      this.playStatusText = (Number(this.settings.bufferSec) || 0) > 0 ? '正在缓冲视频…' : '加载中…';
      this.saveCurrentHistory(startMs || 0);
      this.startPlayPoll();
    },
    startPlayPoll() {
      this.stopPlayPoll();
      this._playTimer = setInterval(() => this.pollPlayStatus(), 500);
    },
    stopPlayPoll() {
      if (this._playTimer) {
        clearInterval(this._playTimer);
        this._playTimer = 0;
      }
    },
    async pollPlayStatus() {
      if (this.mode !== 'play') return;
      const st = await status();
      if (!st || this.mode !== 'play') return;
      const frames = Number(st.frames) || 0;
      this.play.frames = frames;
      if (typeof st.durationMs === 'number' && st.durationMs > 0) this.play.durationMs = st.durationMs;
      if (st.state) this.play.state = st.state;
      if (st.state === 'error') {
        this.playWaitingFrame = false;
        this._seekIssuedAt = 0;
        this.playStatusText = st.lastErrorMsg || st.lastError || '播放器错误';
        this.stopPlayPoll();
        return;
      }
      if (this.playWaitingFrame) {
        const readyBase = (st.state === 'playing' || st.state === 'paused') && !st.seekPending && !st.resyncing && frames > 0;
        let ready = false;
        if (readyBase) {
          if (this._seekIssuedAt > 0) {
            ready = (Date.now() - this._seekIssuedAt >= 350) || (frames < this._seekFramesBefore);
          } else {
            ready = true;
          }
        }
        if (ready) {
          this.playWaitingFrame = false;
          this._seekIssuedAt = 0;
          this.playStatusText = '播放中';
        }
      } else if (st.state === 'playing' && frames > 0) {
        this.playStatusText = '播放中';
      }
      if (typeof st.positionMs === 'number' && this.seekingVal < 0 && !this.playWaitingFrame) {
        this.play.positionMs = st.positionMs;
      }
      if (st.videoWidth > 0 && st.videoHeight > 0 && (st.videoWidth !== this.play.videoWidth || st.videoHeight !== this.play.videoHeight)) {
        this.play.videoWidth = st.videoWidth;
        this.play.videoHeight = st.videoHeight;
        const r = playVideoRectsFor(st.videoWidth, st.videoHeight, this.profile);
        setVideoRect(r.physical.x, r.physical.y, r.physical.width, r.physical.height);
      }
      if (st.state === 'ended' && this.settings.autoNextEp && this.playEpIdx + 1 < this.detEpisodes.length) {
        this.startPlayEpisode(this.playEpIdx + 1, 0);
      }
    },
    saveCurrentHistory(posMs) {
      const src = this.detCurrentSource;
      const ep = this.detEpisodes[this.playEpIdx];
      if (!src || !ep) return;
      const key = (this.detAnime.id || src.src) + '::' + src.rule.name;
      this.historyRaw = pushHistory(this.historyRaw, {
        key: key,
        subjectId: this.detAnime.id || 0,
        name: this.detAnime.name || this.playTitle,
        nameCn: this.detAnime.nameCn || this.playTitle,
        cover: this.detAnime.cover || '',
        ruleName: src.rule.name,
        sourceSrc: src.src,
        roadIdx: this.detRoadIdx,
        epIdx: this.playEpIdx,
        epName: ep.name || '',
        epUrl: ep.url || '',
        positionMs: posMs != null ? posMs : this.play.positionMs,
        durationMs: this.play.durationMs
      });
      saveHistory(this.historyRaw);
    },
    async onTogglePlayPause() {
      if (this.play.state === 'playing') {
        await pause();
        this.play.state = 'paused';
      } else if (this.play.state === 'paused') {
        await resume();
        this.play.state = 'playing';
      }
    },
    onSeekChanging(e) {
      const v = Number(e && (e.value !== undefined ? e.value : e.detail && e.detail.value));
      if (isFinite(v)) this.seekingVal = Math.max(0, Math.min(this.seekBarMax, v));
    },
    async onSeekChange(e) {
      const v = Number(e && (e.value !== undefined ? e.value : e.detail && e.detail.value));
      this.seekingVal = -1;
      if (!isFinite(v) || !(this.play.durationMs > 0)) return;
      const targetMs = Math.round((v / this.seekBarMax) * this.play.durationMs);
      this.play.positionMs = targetMs;
      this.playWaitingFrame = true;
      this.playStatusText = '加载中…';
      this._seekIssuedAt = Date.now();
      this._seekFramesBefore = this.play.frames || 0;
      await seek(targetMs);
    },
    async onSeekStep(deltaMs) {
      const dur = Number(this.play.durationMs) || 0;
      const target = Math.max(0, dur > 0 ? Math.min(dur - 1000, this.play.positionMs + deltaMs) : this.play.positionMs + deltaMs);
      this.play.positionMs = target;
      this.playWaitingFrame = true;
      this.playStatusText = '加载中…';
      this._seekIssuedAt = Date.now();
      this._seekFramesBefore = this.play.frames || 0;
      await seek(target);
    },
    onPrevEpisode() {
      if (this.playEpIdx > 0) this.startPlayEpisode(this.playEpIdx - 1, 0);
    },
    onNextEpisode() {
      if (this.playEpIdx + 1 < this.detEpisodes.length) this.startPlayEpisode(this.playEpIdx + 1, 0);
    },
    onSwitchPlayRight(t) {
      this.playRightTab = t;
    },
    onSwitchRoadInPlay(rIdx) {
      this.detRoadIdx = rIdx;
      this.syncDetLists();
      const targetIdx = Math.min(this.playEpIdx, Math.max(0, this.detEpisodes.length - 1));
      if (this.detEpisodes[targetIdx]) this.startPlayEpisode(targetIdx, 0);
    },
    async onSwitchSourceInPlay(sIdx) {
      this.detSrcIdx = sIdx;
      this.detRoadIdx = 0;
      await this.ensureSourceChapters(sIdx);
      const targetIdx = Math.min(this.playEpIdx, Math.max(0, this.detEpisodes.length - 1));
      if (this.detEpisodes[targetIdx]) this.startPlayEpisode(targetIdx, 0);
    },
    async onRecoverPlayer() {
      this.playStatusText = '正在重载播放器…';
      await recover();
      this.startPlayEpisode(this.playEpIdx, this.play.positionMs || 0);
    },
    async onBackFromPlay() {
      // 参考 PenBili onBack：先同步递增代际，再停止播放并等待 KMS 视频平面真正卸载后再切回详情页
      const myGen = (this._playGen || 0) + 1;
      this._playGen = myGen;
      this.stopPlayPoll();
      if (this.mode === 'play' && this.play.positionMs > 0) this.saveCurrentHistory(this.play.positionMs);
      keepScreenOff();
      await this.closeNativeSession(false);
      if (this._playGen !== myGen) return;
      this.mode = 'detail';
      this.playWaitingFrame = false;
      this.play = { state: 'idle', positionMs: 0, durationMs: 0, frames: 0, videoWidth: 1280, videoHeight: 720 };
    },
    async closeNativeSession(doRelease) {
      try {
        await stop();
        // 轮询等待 native worker 拆完管线并释放 KMS 平面（最多 900ms，通常 150ms 内完成）
        const t0 = Date.now();
        while (Date.now() - t0 < 900) {
          const st = await status();
          if (!st || st.planeActive === false || st.state === 'idle' || st.state === 'stopped') break;
          await new Promise((r) => setTimeout(r, 80));
        }
        if (doRelease) await release();
      } catch (e) { /* 忽略 */ }
    },
    async teardownPlay(doRelease) {
      this.stopPlayPoll();
      if (this.mode === 'play' && this.play.positionMs > 0) this.saveCurrentHistory(this.play.positionMs);
      keepScreenOff();
      await this.closeNativeSession(!!doRelease);
    }
  }
};
</script>

<style lang="less" scoped>
@import "base.less";
</style>
