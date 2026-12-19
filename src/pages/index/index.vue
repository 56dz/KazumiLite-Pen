<template>
  <div class="kz-page" :style="st(L.page, theme.s.page)">
    <!-- 隐藏 <video> 仅用于在拉起系统播放器前预设 libfalcon 全局音频设备（蓝牙 A2DP / 扬声器） -->
    <video ref="sysAudioBridge" class="sys-audio-bridge"></video>
    <!-- 0. 首次使用 / 手动检测可用流 整屏磨砂弹窗（v-if 切换，零 position:fixed/absolute） -->
    <div v-if="showProbeModal" class="kz-modal-mask" :style="st(L.page, theme.s.page)">
      <div class="kz-modal-card" :style="theme.s.modalCard">
        <text class="kz-modal-title" :style="theme.s.text">{{ probeModalTitle }}</text>
        <text class="kz-modal-sub" :style="theme.s.textDim">{{ probeModalProgress }}</text>
        <scroller class="kz-modal-list" scroll-direction="vertical" show-scrollbar="false">
          <div class="kz-modal-grid">
            <div class="kz-modal-cell" v-for="r in probeModalItems" :key="'pm-' + r.name">
              <text class="kz-modal-name" :style="theme.s.text">{{ r.name }}</text>
              <text class="kz-modal-stat" :style="r.enabled !== false ? theme.s.accentText : theme.s.textDim">{{ r.probeReason || (r.enabled !== false ? '可用' : '不可用') }}</text>
            </div>
          </div>
        </scroller>
        <div class="kz-modal-actions">
          <div class="kz-modal-btn" :style="theme.s.btnTonal" @click="onCloseProbeModal">
            <text class="kz-modal-btn-t" :style="theme.s.btnTonalText">{{ ruleProbing ? '后台继续' : '完成' }}</text>
          </div>
        </div>
      </div>
    </div>

    <!-- 1. 浏览态（时间表 / 推荐 / 搜索 / 追番 / 我的） -->
    <div v-else-if="mode === 'browse'" class="kz-body" :style="L.body">
      <div class="kz-nav" :style="st(L.nav, theme.s.nav)">
        <image class="kz-logo" :src="logoIcon" resize="contain"></image>
        <div
          class="kz-tab"
          v-for="t in navTabs"
          :key="t.id"
          :style="tab === t.id ? theme.s.tabOn : theme.s.tab"
          @click="onSwitchTab(t.id)"
        >
          <text
            :class="tab === t.id ? 'kz-tab-t kz-tab-t-on' : 'kz-tab-t'"
            :style="tab === t.id ? theme.s.tabTextOn : theme.s.tabText"
          >{{ t.label }}</text>
        </div>
      </div>

      <div class="kz-content" :style="L.content">
        <!-- 时间表 & 推荐 共用顶部栏 -->
        <div v-if="tab === 'calendar' || tab === 'popular'" class="kz-topbar" :style="L.topBar">
          <scroller class="kz-chip-scroll" scroll-direction="horizontal" show-scrollbar="false">
            <div class="kz-chip-row" v-if="tab === 'calendar'">
              <div
                class="kz-chip"
                v-for="d in weekdays"
                :key="d.id"
                :style="calDay === d.id ? theme.s.chipOn : theme.s.chip"
                @click="onPickWeekday(d.id)"
              >
                <text
                  :class="calDay === d.id ? 'kz-chip-t kz-chip-t-on' : 'kz-chip-t'"
                  :style="calDay === d.id ? theme.s.chipTextOn : theme.s.chipText"
                >{{ d.label }}</text>
              </div>
            </div>
            <div class="kz-chip-row" v-else>
              <div
                class="kz-chip"
                v-for="tg in popularTags"
                :key="tg.id"
                :style="popTag === tg.id ? theme.s.chipOn : theme.s.chip"
                @click="onPickPopTag(tg.id)"
              >
                <text
                  :class="popTag === tg.id ? 'kz-chip-t kz-chip-t-on' : 'kz-chip-t'"
                  :style="popTag === tg.id ? theme.s.chipTextOn : theme.s.chipText"
                >{{ tg.label }}</text>
              </div>
            </div>
          </scroller>
          <div v-if="tab === 'calendar'" class="kz-top-act" :style="theme.s.btnTonal" @click="onCycleSeason">
            <text class="kz-top-act-t" :style="theme.s.btnTonalText">{{ seasonLabel }}</text>
          </div>
          <div class="kz-top-act" :style="theme.s.btnMuted" @click="onRefreshCurrent">
            <text class="kz-top-act-t" :style="theme.s.text">刷新</text>
          </div>
        </div>

        <!-- 浏览网格：时间表 / 推荐 -->
        <scroller
          v-if="tab === 'calendar' || tab === 'popular'"
          class="kz-scroll"
          :style="L.browseBody"
          scroll-direction="vertical"
          show-scrollbar="false"
        >
          <div v-if="browseStateText" class="kz-state-row" :style="L.wide">
            <text class="kz-state-t" :style="theme.s.textDim">{{ browseStateText }}</text>
          </div>
          <div class="kz-grid" :style="L.grid">
            <div
              class="kz-card"
              v-for="item in activeAnimeList"
              :key="item.id + '-' + item.name"
              :style="st(L.card, theme.s.card)"
              @click="onOpenDetail(item)"
            >
              <div class="kz-thumb-wrap" :style="L.thumb">
                <image class="kz-thumb" :style="L.thumb" :src="coverSrc(item.cover) || logoIcon" resize="cover"></image>
              </div>
              <div class="kz-card-info" :style="L.vinfo">
                <div class="kz-card-title-box">
                  <text class="kz-card-title" :style="theme.s.text">{{ item.nameCn || item.name }}</text>
                </div>
                <div class="kz-card-meta-row">
                  <text class="kz-card-meta" :style="theme.s.textDim">{{ item.airDate || (item.tags && item.tags[0]) || '番剧' }}</text>
                  <text class="kz-card-score" :style="theme.s.accentText">{{ item.score ? (item.score + '分') : '' }}</text>
                </div>
              </div>
            </div>
          </div>
          <div
            v-if="tab === 'popular' && popItems.length > 0 && popHasMore && !popLoading"
            class="kz-more-btn"
            :style="st(L.wide, theme.s.card)"
            @click="onLoadMorePopular"
          >
            <text class="kz-more-t" :style="theme.s.accentText">加载更多番剧</text>
          </div>
        </scroller>

        <!-- 搜索页 -->
        <div v-else-if="tab === 'search'" class="kz-scroll" :style="L.content">
          <div class="kz-search-head" :style="L.wide">
            <div class="kz-searchbar" :style="theme.s.card" @click="onOpenSearchInput">
              <text class="kz-search-ph" :style="searchKw ? theme.s.text : theme.s.textDim">{{ searchKw || '点此输入番剧名称搜索…' }}</text>
              <text class="kz-search-ph" :style="theme.s.accentText">搜索</text>
            </div>
            <div class="kz-search-mode-btn" :style="theme.s.btnTonal" @click="onToggleSearchMode">
              <text class="kz-search-mode-t" :style="theme.s.btnTonalText">{{ searchMode === 'rules' ? '规则直搜' : 'Bangumi' }}</text>
            </div>
          </div>
          <scroller class="kz-scroll" scroll-direction="vertical" show-scrollbar="false">
            <div v-if="!searchKw && searchHistory.length" class="kz-hist-wrap" :style="L.wide">
              <div class="kz-hist-head">
                <text class="kz-hist-lbl" :style="theme.s.textDim">最近搜索</text>
                <div class="kz-top-act" :style="theme.s.btnMuted" @click="onClearSearchHistory">
                  <text class="kz-top-act-t" :style="theme.s.textDim">清空</text>
                </div>
              </div>
              <div class="kz-hist-chips">
                <div
                  class="kz-hchip"
                  v-for="w in searchHistory"
                  :key="w"
                  :style="theme.s.chip"
                  @click="onPickSearchWord(w)"
                >
                  <text class="kz-chip-t" :style="theme.s.text">{{ w }}</text>
                </div>
              </div>
            </div>
            <div v-if="searchStatusText" class="kz-state-row" :style="L.wide">
              <text class="kz-state-t" :style="theme.s.textDim">{{ searchStatusText }}</text>
            </div>
            <!-- 规则直搜命中（按番名聚合多播放源） -->
            <div v-if="searchMode === 'rules' && searchRuleHits.length" class="kz-grid" :style="L.grid">
              <div
                class="kz-card"
                v-for="hit in searchRuleHits"
                :key="hit.key"
                :style="st(L.card, theme.s.card)"
                @click="onOpenRuleHit(hit)"
              >
                <div class="kz-thumb-wrap" :style="L.thumb">
                  <image class="kz-thumb" :style="L.thumb" :src="coverSrc(hit.cover) || logoIcon" resize="cover"></image>
                </div>
                <div class="kz-card-info" :style="L.vinfo">
                  <div class="kz-card-title-box">
                    <text class="kz-card-title" :style="theme.s.text">{{ hit.nameCn || hit.name }}</text>
                  </div>
                  <div class="kz-card-meta-row">
                    <text class="kz-card-meta" :style="theme.s.textDim">{{ hit.sources && hit.sources.length > 1 ? (hit.sources.length + ' 个播放源') : (hit.sources && hit.sources[0] ? hit.sources[0].label : '播放源') }}</text>
                    <text v-if="hit.sources && hit.sources.length > 1" class="kz-card-score" :style="theme.s.accentText">{{ hit.sources[0].label }}</text>
                  </div>
                </div>
              </div>
            </div>
            <!-- Bangumi 番剧命中 -->
            <div v-if="searchMode === 'bgm' && searchBgmHits.length" class="kz-grid" :style="L.grid">
              <div
                class="kz-card"
                v-for="item in searchBgmHits"
                :key="'bgm-' + item.id"
                :style="st(L.card, theme.s.card)"
                @click="onOpenDetail(item)"
              >
                <div class="kz-thumb-wrap" :style="L.thumb">
                  <image class="kz-thumb" :style="L.thumb" :src="coverSrc(item.cover) || logoIcon" resize="cover"></image>
                </div>
                <div class="kz-card-info" :style="L.vinfo">
                  <div class="kz-card-title-box">
                    <text class="kz-card-title" :style="theme.s.text">{{ item.nameCn || item.name }}</text>
                  </div>
                  <div class="kz-card-meta-row">
                    <text class="kz-card-meta" :style="theme.s.textDim">{{ item.airDate || 'Bangumi' }}</text>
                    <text class="kz-card-score" :style="theme.s.accentText">{{ item.score ? (item.score + '分') : '' }}</text>
                  </div>
                </div>
              </div>
            </div>
          </scroller>
        </div>

        <!-- 追番 / 历史 / 离线缓存页 -->
        <div v-else-if="tab === 'library'" class="kz-scroll" :style="L.content">
          <div class="kz-topbar" :style="L.topBar">
            <div class="kz-chip-row">
              <div class="kz-chip" :style="libSub === 'collect' ? theme.s.chipOn : theme.s.chip" @click="onSwitchLibSub('collect')">
                <text class="kz-chip-t" :style="libSub === 'collect' ? theme.s.chipTextOn : theme.s.chipText">追番 ({{ collects.length }})</text>
              </div>
              <div class="kz-chip" :style="libSub === 'history' ? theme.s.chipOn : theme.s.chip" @click="onSwitchLibSub('history')">
                <text class="kz-chip-t" :style="libSub === 'history' ? theme.s.chipTextOn : theme.s.chipText">观看历史 ({{ historyList.length }})</text>
              </div>
              <div class="kz-chip" :style="libSub === 'cache' ? theme.s.chipOn : theme.s.chip" @click="onSwitchLibSub('cache')">
                <text class="kz-chip-t" :style="libSub === 'cache' ? theme.s.chipTextOn : theme.s.chipText">离线缓存 ({{ videoCacheList.length }})</text>
              </div>
            </div>
            <div v-if="libSub === 'history' && historyList.length" class="kz-top-act" :style="theme.s.btnMuted" @click="onClearHistory">
              <text class="kz-top-act-t" :style="theme.s.textDim">清空</text>
            </div>
            <div v-if="libSub === 'cache' && videoCacheList.length" class="kz-top-act" :style="theme.s.btnMuted" @click="onClearVideoCache">
              <text class="kz-top-act-t" :style="theme.s.textDim">清空 ({{ videoCacheSizeText }})</text>
            </div>
          </div>
          <scroller class="kz-scroll" :style="L.browseBody" scroll-direction="vertical" show-scrollbar="false">
            <div v-if="libSub === 'collect' && !collects.length" class="kz-state-row" :style="L.wide">
              <text class="kz-state-t" :style="theme.s.textDim">还没有追番记录，点开任意番剧可收藏</text>
            </div>
            <div v-if="libSub === 'collect' && collectCards.length" class="kz-grid" :style="L.grid">
              <div
                class="kz-card"
                v-for="item in collectCards"
                :key="'col-' + (item.animeKey || item.id || item.name)"
                :style="st(L.card, theme.s.card)"
                @click="onOpenDetail(item)"
              >
                <div class="kz-thumb-wrap" :style="L.thumb">
                  <image class="kz-thumb" :style="L.thumb" :src="coverSrc(item.cover) || logoIcon" resize="cover"></image>
                </div>
                <div class="kz-card-info" :style="L.vinfo">
                  <div class="kz-card-title-box">
                    <text class="kz-card-title" :style="theme.s.text">{{ item.nameCn || item.name }}</text>
                  </div>
                  <div class="kz-card-meta-row">
                    <text class="kz-card-meta" :style="theme.s.accentText">{{ collectLabel(item.collectType) }}</text>
                    <text class="kz-card-score" :style="theme.s.textDim">{{ item.progressText || (item.score ? (item.score + '分') : '') }}</text>
                  </div>
                </div>
              </div>
            </div>
            <div v-if="libSub === 'history' && !historyList.length" class="kz-state-row" :style="L.wide">
              <text class="kz-state-t" :style="theme.s.textDim">暂无观看历史</text>
            </div>
            <div v-if="libSub === 'history' && historyList.length" class="kz-grid" :style="L.grid">
              <div
                class="kz-card"
                v-for="h in historyList"
                :key="h.key"
                :style="st(L.card, theme.s.card)"
                @click="onResumeHistory(h)"
              >
                <div class="kz-thumb-wrap" :style="L.thumb">
                  <image class="kz-thumb" :style="L.thumb" :src="h.resolvedCover" resize="cover"></image>
                </div>
                <div class="kz-card-info" :style="L.vinfo">
                  <div class="kz-card-title-box">
                    <text class="kz-card-title" :style="theme.s.text">{{ h.nameCn || h.name }}</text>
                  </div>
                  <div class="kz-card-meta-row">
                    <text class="kz-card-meta" :style="theme.s.accentText">{{ h.epName || h.ruleName || '继续观看' }}</text>
                    <text class="kz-card-score" :style="theme.s.textDim">{{ h.timeAgoText }}</text>
                  </div>
                </div>
              </div>
            </div>
            <div v-if="libSub === 'cache' && !videoCacheList.length" class="kz-state-row" :style="L.wide">
              <text class="kz-state-t" :style="theme.s.textDim">暂无离线缓存视频，在番剧详情页切换「缓存剧集」即可下载</text>
            </div>
            <div v-if="libSub === 'cache' && videoCacheViewList.length" class="kz-grid" :style="L.grid">
              <div
                class="kz-card"
                v-for="vc in videoCacheViewList"
                :key="vc.cacheId"
                :style="st(L.card, theme.s.card)"
              >
                <div class="kz-thumb-wrap" :style="L.thumb" @click="onOpenCachedVideo(vc)">
                  <image class="kz-thumb" :style="L.thumb" :src="vc.resolvedCover" resize="cover"></image>
                </div>
                <div class="kz-card-info" :style="L.vinfo">
                  <div class="kz-card-title-box" @click="onOpenCachedVideo(vc)">
                    <text class="kz-card-title" :style="theme.s.text">{{ (vc.nameCn || vc.name) + ' · ' + vc.epName }}</text>
                  </div>
                  <div class="kz-card-cache-row">
                    <text class="kz-card-meta" :style="vc.status === 'done' ? theme.s.accentText : theme.s.textDim" @click="onOpenCachedVideo(vc)">{{ vc.shortMeta }}</text>
                    <div class="kz-card-del-btn" :style="theme.s.btnMuted" @click="onDeleteVideoCache(vc.cacheId)">
                      <text class="kz-card-del-t" :style="theme.s.text">{{ vc.status === 'downloading' ? '取消' : '删除' }}</text>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </scroller>
        </div>

        <!-- 我的（外观设置 / 规则管理 / 关于） -->
        <div v-else-if="tab === 'mine'" class="kz-scroll" :style="L.content">
          <div class="kz-topbar" :style="L.topBar">
            <div class="kz-chip-row">
              <div class="kz-chip" :style="mineSub === 'settings' ? theme.s.chipOn : theme.s.chip" @click="onSwitchMineSub('settings')">
                <text class="kz-chip-t" :style="mineSub === 'settings' ? theme.s.chipTextOn : theme.s.chipText">外观与设置</text>
              </div>
              <div class="kz-chip" :style="mineSub === 'rules' ? theme.s.chipOn : theme.s.chip" @click="onSwitchMineSub('rules')">
                <text class="kz-chip-t" :style="mineSub === 'rules' ? theme.s.chipTextOn : theme.s.chipText">规则源 ({{ rules.length }})</text>
              </div>
              <div class="kz-chip" :style="mineSub === 'about' ? theme.s.chipOn : theme.s.chip" @click="onSwitchMineSub('about')">
                <text class="kz-chip-t" :style="mineSub === 'about' ? theme.s.chipTextOn : theme.s.chipText">关于</text>
              </div>
            </div>
            <div v-if="mineSub === 'rules'" class="kz-top-act" :style="theme.s.btnMuted" @click="onProbeRulesAvailability">
              <text class="kz-top-act-t" :style="theme.s.text">{{ ruleProbing ? '检测中…' : '检测可用流' }}</text>
            </div>
            <div v-if="mineSub === 'rules'" class="kz-top-act" :style="theme.s.btnTonal" @click="onSyncRuleShop">
              <text class="kz-top-act-t" :style="theme.s.btnTonalText">{{ ruleSyncing ? '同步中…' : '同步规则仓库' }}</text>
            </div>
          </div>

          <scroller class="kz-scroll" :style="L.browseBody" scroll-direction="vertical" show-scrollbar="false">
            <div v-if="mineSub === 'settings'" class="kz-table-grid" :style="L.grid">
              <div class="kz-table-cell" :style="st(L.tableCard, theme.s.card)" @click="onCycleThemeColor">
                <div class="kz-table-cell-top">
                  <text class="kz-table-title" :style="theme.s.text">主题配色</text>
                  <text class="kz-table-sub" :style="theme.s.textDim">磨砂玻璃高亮主色（7 色柔光）</text>
                </div>
                <div class="kz-table-actions">
                  <div class="kz-table-btn" :style="theme.s.btnTonal">
                    <text class="kz-table-btn-t" :style="theme.s.btnTonalText">{{ theme.colorLabel }}</text>
                  </div>
                </div>
              </div>

              <div class="kz-table-cell" :style="st(L.tableCard, theme.s.card)" @click="onCycleThemeMode">
                <div class="kz-table-cell-top">
                  <text class="kz-table-title" :style="theme.s.text">外观底色</text>
                  <text class="kz-table-sub" :style="theme.s.textDim">OLED 纯黑 / 深空灰 / 浅雾白</text>
                </div>
                <div class="kz-table-actions">
                  <div class="kz-table-btn" :style="theme.s.btnMuted">
                    <text class="kz-table-btn-t" :style="theme.s.text">{{ theme.modeLabel }}</text>
                  </div>
                </div>
              </div>

              <div class="kz-table-cell" :style="st(L.tableCard, theme.s.card)" @click="onCycleFrostLevel">
                <div class="kz-table-cell-top">
                  <text class="kz-table-title" :style="theme.s.text">磨砂雾度</text>
                  <text class="kz-table-sub" :style="theme.s.textDim">轻雾 / 标准 / 深邃通透层</text>
                </div>
                <div class="kz-table-actions">
                  <div class="kz-table-btn" :style="theme.s.btnMuted">
                    <text class="kz-table-btn-t" :style="theme.s.text">{{ theme.frostLabel }}</text>
                  </div>
                </div>
              </div>

              <div class="kz-table-cell" :style="st(L.tableCard, theme.s.card)" @click="onCycleBangumiAccel">
                <div class="kz-table-cell-top">
                  <text class="kz-table-title" :style="theme.s.text">Bangumi 加速</text>
                  <text class="kz-table-sub" :style="theme.s.textDim">国内网络建议开启镜像加速</text>
                </div>
                <div class="kz-table-actions">
                  <div class="kz-table-btn" :style="theme.s.btnMuted">
                    <text class="kz-table-btn-t" :style="theme.s.text">{{ settings.bangumiAccel === 'direct' ? '直连' : '镜像加速' }}</text>
                  </div>
                </div>
              </div>

              <div class="kz-table-cell" :style="st(L.tableCard, theme.s.card)">
                <div class="kz-table-cell-top">
                  <text class="kz-table-title" :style="theme.s.text">播放引擎</text>
                  <text class="kz-table-sub" :style="theme.s.textDim">在线系统 / 离线内置 · {{ deviceLabel }}</text>
                </div>
                <div class="kz-table-actions">
                  <div class="kz-table-btn" :style="theme.s.btnTonal">
                    <text class="kz-table-btn-t" :style="theme.s.btnTonalText">双引擎</text>
                  </div>
                </div>
              </div>

              <div class="kz-table-cell" :style="st(L.tableCard, theme.s.card)" @click="onClearDataCache">
                <div class="kz-table-cell-top">
                  <text class="kz-table-title" :style="theme.s.text">页面数据缓存</text>
                  <text class="kz-table-sub" :style="theme.s.textDim">{{ cacheSummaryText }}</text>
                </div>
                <div class="kz-table-actions">
                  <div class="kz-table-btn" :style="theme.s.btnMuted">
                    <text class="kz-table-btn-t" :style="theme.s.text">{{ dataCacheClearedNote || '清数据缓存' }}</text>
                  </div>
                </div>
              </div>

              <div class="kz-table-cell" :style="st(L.tableCard, theme.s.card)" @click="onCheckAppUpdate">
                <div class="kz-table-cell-top">
                  <text class="kz-table-title" :style="theme.s.text">检查软件更新</text>
                  <text class="kz-table-sub" :style="theme.s.textDim">当前版本 v{{ appVersion }}</text>
                </div>
                <div class="kz-table-actions">
                  <div class="kz-table-btn" :style="theme.s.btnTonal">
                    <text class="kz-table-btn-t" :style="theme.s.btnTonalText">{{ updStatusText || '检查' }}</text>
                  </div>
                </div>
              </div>
            </div>

            <div v-else-if="mineSub === 'rules'">
              <div v-if="ruleSyncNote || ruleProbeNote" class="kz-state-row" :style="L.wide">
                <text class="kz-state-t" :style="theme.s.accentText">{{ ruleProbeNote || ruleSyncNote }}</text>
              </div>
              <div class="kz-table-grid" :style="L.grid">
                <div
                  class="kz-table-cell"
                  v-for="r in rules"
                  :key="r.name"
                  :style="st(L.tableCard, theme.s.card)"
                  @click="onToggleRuleEnabled(r.name)"
                >
                  <div class="kz-table-cell-top">
                    <text class="kz-table-title" :style="theme.s.text">{{ r.name }} (v{{ r.version }})</text>
                    <text class="kz-table-sub" :style="theme.s.textDim">{{ (r.searchMode === 'api' ? 'API' : 'XPath') + ' · ' + (r.probeReason ? r.probeReason + ' · ' : '') + r.baseURL }}</text>
                  </div>
                  <div class="kz-table-actions">
                    <div class="kz-table-btn" :style="r.enabled !== false ? theme.s.btnTonal : theme.s.btnMuted">
                      <text class="kz-table-btn-t" :style="r.enabled !== false ? theme.s.btnTonalText : theme.s.textDim">{{ r.enabled !== false ? '已启用' : '已停用' }}</text>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div v-else class="kz-about-wrap">
              <div class="kz-about-left">
                <text class="kz-row-title" :style="theme.s.text">KazumiLite-Pen v{{ appVersion }}</text>
                <text class="kz-row-sub" :style="theme.s.textDim">适配有道词典笔 X6 Pro / X7 Pro / X7 / P5 的圆角磨砂玻璃追番应用。完整兼容 Kazumi API/XPath 规则与多协议流解析，直接调用有道系统播放器硬解播放。</text>
                <text class="kz-row-sub" :style="theme.s.accentText">设备：{{ deviceLabel }} · 规则仓库：Predidit/KazumiRules</text>
              </div>
              <div v-if="aboutQrRows.length" class="kz-about-qr">
                <div class="kz-aq-row" v-for="(row, ri) in aboutQrRows" :key="ri">
                  <div
                    v-for="(seg, si) in row"
                    :key="si"
                    :class="'kz-aq-seg aq-l-' + seg.l + (seg.d ? ' qr-dark' : '')"
                  ></div>
                </div>
              </div>
            </div>
          </scroller>
        </div>
      </div>
    </div>

    <!-- 2. 番剧详情与选集页（点击剧集解析流并直接拉起有道系统播放器） -->
    <div v-else-if="mode === 'detail'" class="kz-det-page" :style="L.body">
      <div class="kz-det-left" :style="st(L.detailLeft, theme.s.nav)">
        <div class="kz-det-top">
          <div class="kz-back-pill" :style="theme.s.btnMuted" @click="onBackFromDetail">
            <image class="kz-back-ic" :src="backIcon" resize="contain"></image>
            <text class="kz-back-t" :style="theme.s.text">返回</text>
          </div>
          <div class="kz-collect-pill" :style="detCollectType ? theme.s.btnTonal : theme.s.btnMuted" @click="onCycleCollect">
            <text class="kz-collect-t" :style="detCollectType ? theme.s.btnTonalText : theme.s.text">{{ detCollectLabel }}</text>
          </div>
        </div>
        <div class="kz-det-meta">
          <image v-if="detAnime.cover" class="kz-det-cover" :src="coverSrc(detAnime.cover) || logoIcon" resize="cover"></image>
          <div class="kz-det-info">
            <text class="kz-det-title" :style="theme.s.text">{{ detAnime.nameCn || detAnime.name }}</text>
            <text class="kz-det-sub" :style="theme.s.accentText">{{ detMetaLine }}</text>
            <text v-if="detTagsLine" class="kz-det-tags" :style="theme.s.textDim">{{ detTagsLine }}</text>
          </div>
        </div>
        <scroller class="kz-det-desc-scroll" scroll-direction="vertical" show-scrollbar="false">
          <text class="kz-det-desc" :style="theme.s.textDim">{{ detAnime.summary || '暂无简介' }}</text>
        </scroller>
      </div>

      <div class="kz-det-right" :style="L.detailRight">
        <div class="kz-det-sources" :style="st(L.detailHeader, { borderBottomColor: theme.border })">
          <scroller class="kz-chip-scroll" scroll-direction="horizontal" show-scrollbar="false">
            <div class="kz-chip-row">
              <div
                class="kz-chip"
                v-for="(s, si) in detSources"
                :key="s.key"
                :style="detSrcIdx === si ? theme.s.chipOn : theme.s.chip"
                @click="onPickDetSource(si)"
              >
                <text class="kz-chip-t" :style="detSrcIdx === si ? theme.s.chipTextOn : (s.probeStatus === 'fail' ? theme.s.textDim : theme.s.chipText)">{{ sourceChipLabel(s) }}</text>
              </div>
              <div v-if="!detSources.length" class="kz-chip" :style="theme.s.chip">
                <text class="kz-chip-t" :style="theme.s.textDim">{{ detMatching ? '匹配规则源中…' : '暂无匹配源' }}</text>
              </div>
            </div>
          </scroller>
          <div class="kz-top-act" :style="theme.s.btnMuted" @click="onRematchDetail">
            <text class="kz-top-act-t" :style="theme.s.text">{{ detProbing ? '测速中' : '重测' }}</text>
          </div>
        </div>

        <scroller class="kz-scroll" :style="L.detailRightBody" scroll-direction="vertical" show-scrollbar="false">
          <!-- 系统播放器解析与拉起反馈条 -->
          <div v-if="detPlayStatusText" class="kz-play-banner" :style="detPlayIsErr ? theme.s.cardHi : theme.s.statusPill">
            <text class="kz-play-banner-t" :style="detPlayIsErr ? theme.s.dangerText : theme.s.accentText">{{ detPlayStatusText }}</text>
          </div>

          <div class="kz-topbar" :style="L.detailHeader">
            <scroller v-if="detRoads.length > 1" class="kz-chip-scroll" scroll-direction="horizontal" show-scrollbar="false">
              <div class="kz-chip-row">
                <div
                  class="kz-chip"
                  v-for="(rd, ri) in detRoads"
                  :key="'rd-' + ri"
                  :style="detRoadIdx === ri ? theme.s.chipOn : theme.s.chip"
                  @click="onPickDetRoad(ri)"
                >
                  <text class="kz-chip-t" :style="detRoadIdx === ri ? theme.s.chipTextOn : theme.s.chipText">{{ rd.name }} ({{ rd.episodes.length }})</text>
                </div>
              </div>
            </scroller>
            <div v-else class="kz-chip-row">
              <text class="kz-state-t" :style="theme.s.textDim">{{ detCacheMode ? '点击剧集下载缓存，已缓存点击可删除' : '点击剧集播放（已缓存优先本地）' }}</text>
            </div>
            <div class="kz-top-act" :style="detCacheMode ? theme.s.chipOn : theme.s.btnTonal" @click="onToggleDetCacheMode">
              <text class="kz-top-act-t" :style="detCacheMode ? theme.s.chipTextOn : theme.s.btnTonalText">{{ detCacheMode ? '缓存中(切回播放)' : '缓存剧集' }}</text>
            </div>
          </div>

          <div v-if="detStateText" class="kz-state-row">
            <text class="kz-state-t" :style="theme.s.textDim">{{ detStateText }}</text>
          </div>

          <div v-if="detEpisodes.length" class="kz-ep-grid">
            <div
              class="kz-ep-btn"
              v-for="(ep, ei) in detEpisodes"
              :key="'ep-' + ei + '-' + ep.name"
              :style="st(L.epBtn, episodeBtnStyle(ei, ep))"
              @click="onTapEpisode(ei)"
            >
              <text class="kz-ep-btn-t" :style="detResolvingEpIdx === ei ? theme.s.chipTextOn : theme.s.text">{{ episodeBtnLabel(ei, ep) }}</text>
            </div>
          </div>
        </scroller>
      </div>
    </div>
  </div>
</template>

<script>
import logoIcon from '../../assets/icons/logo.png';
import backIcon from '../../assets/icons/back.png';
import { ensureProfile, currentProfile } from '../../services/device_profile.js';
import { layoutFor, layoutStyles } from '../../services/layout.js';
import { buildTheme, THEME_COLORS, THEME_MODES, FROST_LEVELS } from '../../services/kazumi/theme.js';
import {
  WEEKDAYS, POPULAR_TAGS, seasonRange, fetchCalendar, fetchPopular, searchBangumi, fetchSubjectDetail
} from '../../services/kazumi/bangumi.js';
import {
  loadRules, saveRules, fetchRuleShopIndex, fetchRuleJson,
  searchByRule, mergeSearchHits, fetchChaptersByRule, resolveEpisodeStream, measureStreamSpeed,
  probeAllRulesAvailability, probeAnimeSources, sortSourcesByQuality, sortRulesByPerformance
} from '../../services/kazumi/rules.js';
import {
  COLLECT_TYPES, DEFAULT_SETTINGS, CHAPTER_CACHE_TTL_MS,
  loadSettings, saveSettings, loadCollects, saveCollects, upsertCollect, findCollect,
  loadHistory, saveHistory, pushHistory, pruneHistory,
  loadAnimeStreamCache, saveAnimeStreamCache, pushAnimeStreamCache, pruneAnimeStreamCache, findAnimeStreamCache,
  animeProgressKey, findAnimeHistory, isSameAnime,
  loadSearchHistory, saveSearchHistory, pushSearchHistory,
  formatTimeAgo
} from '../../services/kazumi/library.js';
import {
  loadDataCache, saveDataCache, clearDataCache, getDataCacheStats,
  getCalendarFromCache, setCalendarInCache,
  getPopularFromCache, setPopularInCache,
  getDetailFromCache, setDetailInCache
} from '../../services/kazumi/data_cache.js';
import {
  MAX_COVER_CACHE,
  loadCoverCache, saveCoverCache, verifyCoverCache, pruneCoverCache,
  clearCoverCache, resolveCoverSrc, getCoverCacheStats, downloadCoverToCache
} from '../../services/kazumi/cover_cache.js';
import {
  formatBytes, toFilePlayUrl,
  loadVideoCache, saveVideoCache, findCachedEpisode, listCachedEpisodesForAnime,
  verifyVideoCacheItems, removeVideoCacheItem, startEpisodeOfflineDownload,
  cleanupOrphanTmpFiles
} from '../../services/kazumi/offline_cache.js';
import { loadHttpJson } from '../../services/net.js';
import { launchBuiltinPlayer, playWithSystemPlayer } from '../../services/player.js';
import { imeInput } from '../../services/input.js';
import { encodeQr, rowRuns } from '../../services/qrcode.js';
import { APP_VERSION, REPO_URL, checkUpdate, installLocalAmr } from '../../services/updater.js';
import { KEYS, setString } from '../../services/storage.js';

export default {
  data() {
    const prof = currentProfile();
    const L = layoutStyles(layoutFor(prof.logical.width, prof.logical.height));
    const initTheme = buildTheme(DEFAULT_SETTINGS.themeColor, DEFAULT_SETTINGS.themeMode, DEFAULT_SETTINGS.frostLevel);
    const todayWd = new Date().getDay();
    return {
      logoIcon,
      backIcon,
      appVersion: APP_VERSION,
      profile: prof,
      L: L,
      settings: Object.assign({}, DEFAULT_SETTINGS),
      theme: initTheme,
      mode: 'browse',
      tab: 'calendar',
      navTabs: [
        { id: 'calendar', label: '时间表' },
        { id: 'popular', label: '推荐' },
        { id: 'search', label: '搜索' },
        { id: 'library', label: '追番' },
        { id: 'mine', label: '我的' }
      ],
      weekdays: WEEKDAYS,
      popularTags: POPULAR_TAGS,
      calDay: todayWd === 0 ? 7 : todayWd,
      seasonOffset: 0,
      calDays: [[], [], [], [], [], [], []],
      calLoading: false,
      calError: '',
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
      searchRuleHits: [],
      searchBgmHits: [],
      searchHistory: [],
      libSub: 'collect',
      collects: [],
      historyRaw: [],
      animeStreamCache: [],
      dataCache: { version: 1, calendars: {}, popular: {}, details: {} },
      coverCache: { version: 1, items: {} },
      dataCacheClearedNote: '',
      videoCacheList: [],
      mineSub: 'settings',
      rules: [],
      ruleSyncing: false,
      ruleSyncNote: '',
      ruleProbing: false,
      ruleProbeNote: '',
      showProbeModal: false,
      probeModalTitle: '首次使用，检测可用流',
      probeModalProgress: '正在检测各流可用性与速率…',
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
      detProbing: false,
      detStateText: '',
      detPlayStatusText: '',
      detPlayIsErr: false,
      detResolvingEpIdx: -1,
      detCacheMode: false
    };
  },
  computed: {
    deviceLabel() {
      const p = this.profile || {};
      const w = (p.logical && p.logical.width) || 960;
      const h = (p.logical && p.logical.height) || 266;
      return (p.label || 'X6 Pro') + ' (' + w + 'x' + h + ')';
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
    collectCards() {
      return (this.collects || []).map((c) => {
        const hist = findAnimeHistory(this.historyRaw, {
          subjectId: c.id,
          name: c.name,
          nameCn: c.nameCn
        });
        let progressText = '';
        if (hist && hist.epName) {
          progressText = '看到 ' + hist.epName;
        }
        return Object.assign({}, c, { progressText: progressText });
      });
    },
    historyList() {
      return pruneHistory(this.historyRaw, this.collects).map((h) => {
        const rawCover = h.cover || this.findFallbackCover(h);
        return Object.assign({}, h, {
          cover: rawCover,
          resolvedCover: this.coverSrc(rawCover) || this.logoIcon,
          timeAgoText: h.at ? formatTimeAgo(h.at) : '最近观看',
          posText: (h.epName ? (h.epName + ' · ') : '') + (h.at ? formatTimeAgo(h.at) : '最近观看')
        });
      });
    },
    videoCacheViewList() {
      return (this.videoCacheList || []).map((vc) => {
        const rawCover = vc.cover || this.findFallbackCover(vc);
        let shortMeta = '';
        if (vc.status === 'done') {
          shortMeta = formatBytes(vc.bytesDone || vc.bytesTotal);
        } else if (vc.status === 'downloading') {
          if (vc.segTotal > 0) shortMeta = Math.round((vc.segDone * 100) / vc.segTotal) + '%';
          else if (vc.bytesTotal > 0) shortMeta = Math.round((vc.bytesDone * 100) / vc.bytesTotal) + '%';
          else shortMeta = formatBytes(vc.bytesDone);
        } else {
          shortMeta = '失败';
        }
        return Object.assign({}, vc, {
          cover: rawCover,
          resolvedCover: this.coverSrc(rawCover) || this.logoIcon,
          shortMeta: shortMeta
        });
      });
    },
    detCollectType() {
      const hit = findCollect(this.collects, this.detAnime);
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
      if (a.score) parts.push(a.score + '分');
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
    videoCacheSizeText() {
      let total = 0;
      for (let i = 0; i < this.videoCacheList.length; i++) {
        total += Number(this.videoCacheList[i].bytesDone || this.videoCacheList[i].bytesTotal || 0);
      }
      return formatBytes(total);
    },
    cacheSummaryText() {
      const ds = getDataCacheStats(this.dataCache);
      const cs = getCoverCacheStats(this.coverCache);
      return '数据 ' + ds.totalCount + ' 项 · 封面 ' + cs.count + ' 张 · 剧集 ' + (this.animeStreamCache ? this.animeStreamCache.length : 0) + ' 部 · 视频 ' + this.videoCacheList.length + ' 集';
    }
  },
  mounted() {
    this.initApp();
  },
  beforeDestroy() {
    this._playGen = (this._playGen || 0) + 1;
    if (this._dlPollTimer) {
      clearInterval(this._dlPollTimer);
      this._dlPollTimer = 0;
    }
    if (typeof globalThis !== 'undefined') globalThis.__kazumiOnHide = null;
  },
  methods: {
    coverSrc(url) {
      return resolveCoverSrc(this.coverCache, url);
    },
    findFallbackCover(item) {
      if (!item) return '';
      if (item.cover) return item.cover;
      const col = findCollect(this.collects, item);
      if (col && col.cover) return col.cover;
      const sid = Number(item.subjectId || item.id) || 0;
      if (sid > 0 && this.dataCache && this.dataCache.details && this.dataCache.details[String(sid)]) {
        const d = this.dataCache.details[String(sid)].item;
        if (d && d.cover) return d.cover;
      }
      for (let i = 0; i < (this.historyRaw || []).length; i++) {
        const h = this.historyRaw[i];
        if (h && h.cover && isSameAnime(h, item)) return h.cover;
      }
      return '';
    },
    collectPinnedCovers() {
      const urls = [];
      const pushList = (arr) => {
        if (!Array.isArray(arr)) return;
        for (let i = 0; i < arr.length; i++) {
          if (arr[i] && arr[i].cover) urls.push(arr[i].cover);
        }
      };
      pushList(this.collects);
      pushList(this.historyRaw);
      pushList(this.videoCacheList);
      return urls;
    },
    enqueueCoversFromList(list, maxAdd) {
      if (!Array.isArray(list) || !list.length) return;
      if (!this._coverQueue) this._coverQueue = [];
      if (!this._coverQueuedSet) this._coverQueuedSet = {};
      const limit = Math.max(1, Number(maxAdd) || 24);
      let added = 0;
      for (let i = 0; i < list.length && added < limit; i++) {
        const it = list[i];
        const u = typeof it === 'string' ? it.trim() : (it && typeof it.cover === 'string' ? it.cover.trim() : '');
        if (!u || !/^https?:\/\//i.test(u)) continue;
        if (this.coverCache && this.coverCache.items && this.coverCache.items[u]) continue;
        if (this._coverQueuedSet[u]) continue;
        this._coverQueuedSet[u] = 1;
        this._coverQueue.push(u);
        added += 1;
      }
      if (added > 0) this.pumpCoverQueue();
    },
    async pumpCoverQueue() {
      if (this._coverPumping) return;
      this._coverPumping = true;
      let dirty = false;
      try {
        const mod = await loadHttpJson();
        if (!mod || typeof mod.startDownload !== 'function') return;
        while (this._coverQueue && this._coverQueue.length) {
          const batch = this._coverQueue.splice(0, 2);
          const results = await Promise.all(batch.map((u) => downloadCoverToCache(u, mod)));
          let batchUpdated = false;
          for (let i = 0; i < results.length; i++) {
            const res = results[i];
            if (res && res.ok && res.url && res.path) {
              const nextItems = Object.assign({}, this.coverCache.items, {
                [res.url]: { path: res.path, size: res.size, at: res.at }
              });
              this.coverCache = { version: 1, items: nextItems };
              batchUpdated = true;
              dirty = true;
            }
          }
          if (batchUpdated) {
            saveCoverCache(this.coverCache);
          }
        }
        if (dirty) {
          this.coverCache = pruneCoverCache(this.coverCache, mod, MAX_COVER_CACHE, this.collectPinnedCovers());
          saveCoverCache(this.coverCache);
        }
      } finally {
        this._coverPumping = false;
      }
    },
    st(a, b) {
      return Object.assign({}, a || {}, b || {});
    },
    sourceChipLabel(s) {
      if (!s) return '';
      if (s.available) {
        const meta = [];
        if (s.speedText) meta.push(s.speedText);
        if (s.latencyMs > 0) meta.push(s.latencyMs + 'ms');
        return meta.length ? (s.label + ' · ' + meta.join(' ')) : s.label;
      }
      if (s.probeStatus === 'fail') return s.label + ' (不可用)';
      return s.label;
    },
    collectLabel(type) {
      const found = COLLECT_TYPES.find((x) => x.id === type);
      return found ? found.label : '在看';
    },
    async initApp() {
      const prof = await ensureProfile();
      if (prof && prof.logical) {
        this.profile = prof;
        this.L = layoutStyles(layoutFor(prof.logical.width, prof.logical.height));
      }
      this.settings = await loadSettings();
      this.theme = buildTheme(this.settings.themeColor, this.settings.themeMode, this.settings.frostLevel);
      this.collects = await loadCollects();
      this.historyRaw = pruneHistory(await loadHistory(), this.collects);
      this.animeStreamCache = pruneAnimeStreamCache(await loadAnimeStreamCache(), this.collects);
      this.dataCache = await loadDataCache();
      const mod = await loadHttpJson();
      const rawCoverCache = await loadCoverCache();
      const verifiedCoverCache = verifyCoverCache(rawCoverCache, mod);
      this.coverCache = verifiedCoverCache;
      if (Object.keys(verifiedCoverCache.items).length !== Object.keys(rawCoverCache.items).length) {
        saveCoverCache(this.coverCache);
      }
      const rawVc = await loadVideoCache();
      this.videoCacheList = verifyVideoCacheItems(rawVc, mod);
      if (this.videoCacheList.length !== rawVc.length) saveVideoCache(this.videoCacheList);
      cleanupOrphanTmpFiles(mod, []);
      this.enqueueCoversFromList(this.collectPinnedCovers(), 30);
      this.searchHistory = await loadSearchHistory();
      this.rules = sortRulesByPerformance(await loadRules());
      const qr = encodeQr(REPO_URL);
      if (qr && qr.grid) this.aboutQrRows = rowRuns(qr.grid);
      this.loadCalendar(false);
    },
    onSwitchTab(id) {
      this.tab = id;
      if (id === 'calendar' && !this.activeAnimeList.length && !this.calLoading) this.loadCalendar(false);
      if (id === 'popular' && !this.popItems.length && !this.popLoading) this.loadPopular(true, false);
    },
    onPickWeekday(dayId) {
      this.calDay = dayId;
      this.enqueueCoversFromList(this.calDays[dayId - 1] || [], 20);
    },
    onCycleSeason() {
      this.seasonOffset = this.seasonOffset <= -3 ? 0 : this.seasonOffset - 1;
      this.loadCalendar(false);
    },
    onRefreshCurrent() {
      if (this.tab === 'calendar') this.loadCalendar(true);
      else if (this.tab === 'popular') this.loadPopular(true, true);
    },
    async loadCalendar(forceRefresh) {
      const season = seasonRange(this.seasonOffset);
      const cached = getCalendarFromCache(this.dataCache, season.start);
      if (cached && cached.days && cached.days.some((d) => d && d.length)) {
        this.calDays = cached.days;
        this.calError = '';
        this.enqueueCoversFromList(cached.days[this.calDay - 1] || [], 20);
        if (!forceRefresh && !cached.expired) {
          this.calLoading = false;
          return;
        }
      }
      this.calLoading = !cached;
      this.calError = '';
      const r = await fetchCalendar({
        bangumiAccel: this.settings.bangumiAccel,
        imageAccel: this.settings.imageAccel,
        season: season
      });
      this.calLoading = false;
      if (r.ok) {
        this.calDays = r.days;
        this.dataCache = setCalendarInCache(this.dataCache, season.start, r.days);
        saveDataCache(this.dataCache);
        this.enqueueCoversFromList(r.days[this.calDay - 1] || [], 24);
      } else if (!cached) {
        this.calError = r.message || '时间表加载失败';
      }
    },
    onPickPopTag(tagId) {
      this.popTag = tagId;
      this.loadPopular(true, false);
    },
    onLoadMorePopular() {
      this.loadPopular(false, true);
    },
    async loadPopular(reset, forceRefresh) {
      if (this.popLoading) return;
      if (reset) {
        this.popOffset = 0;
        this.popItems = [];
        this.popHasMore = true;
        const cached = getPopularFromCache(this.dataCache, this.popTag);
        if (cached && cached.items.length) {
          this.popItems = cached.items;
          this.popOffset = cached.items.length;
          this.popHasMore = !cached.noMore;
          this.popError = '';
          if (!forceRefresh && !cached.expired) return;
        }
      }
      this.popLoading = !this.popItems.length;
      this.popError = '';
      const r = await fetchPopular({
        tag: this.popTag,
        limit: 20,
        offset: reset ? 0 : this.popOffset,
        imageAccel: this.settings.imageAccel
      });
      this.popLoading = false;
      if (r.ok) {
        this.popItems = reset ? r.items : this.popItems.concat(r.items);
        this.popOffset = this.popItems.length;
        this.popHasMore = !r.noMore;
        this.enqueueCoversFromList(r.items, 24);
        if (reset) {
          this.dataCache = setPopularInCache(this.dataCache, this.popTag, this.popItems, r.noMore);
          saveDataCache(this.dataCache);
        }
      } else if (!this.popItems.length) {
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
        if (r.ok) {
          this.searchBgmHits = r.items;
          this.enqueueCoversFromList(r.items, 20);
        }
        else this.searchError = r.message || 'Bangumi 搜索失败';
        return;
      }
      const enabled = this.rules.filter((x) => x.enabled !== false);
      const rawHits = [];
      await Promise.all(enabled.map(async (rule) => {
        const res = await searchByRule(rule, kw);
        if (res && res.ok && Array.isArray(res.items)) {
          for (let i = 0; i < res.items.length; i++) {
            const it = res.items[i];
            rawHits.push({
              key: rule.name + '::' + it.src,
              ruleName: rule.name,
              rule: rule,
              name: it.name,
              src: it.src,
              cover: it.cover || ''
            });
          }
        }
      }));
      this.searchRuleHits = mergeSearchHits(rawHits, enabled, kw);
      this.enqueueCoversFromList(this.searchRuleHits, 20);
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
      this.theme = buildTheme(this.settings.themeColor, this.settings.themeMode, this.settings.frostLevel);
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
    onCycleFrostLevel() {
      const idx = FROST_LEVELS.findIndex((f) => f.id === this.settings.frostLevel);
      const next = FROST_LEVELS[(idx + 1) % FROST_LEVELS.length];
      this.saveAndApplySettings({ frostLevel: next.id });
    },
    onCycleBangumiAccel() {
      this.saveAndApplySettings({ bangumiAccel: this.settings.bangumiAccel === 'direct' ? 'mirror' : 'direct' });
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
      for (let i = 0; i < idx.items.length && i < 20; i++) {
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
      const a = this.detAnime;
      if (!a || (!(Number(a.id) > 0) && !String(a.nameCn || a.name || '').trim())) return;
      const order = ['', 'watching', 'wish', 'watched', 'on_hold', 'dropped'];
      const cur = this.detCollectType || '';
      const next = order[(order.indexOf(cur) + 1) % order.length];
      this.collects = upsertCollect(this.collects, a, next || 'none');
      saveCollects(this.collects);
      this.historyRaw = pruneHistory(this.historyRaw, this.collects);
      saveHistory(this.historyRaw, this.collects);
      this.animeStreamCache = pruneAnimeStreamCache(this.animeStreamCache, this.collects);
      saveAnimeStreamCache(this.animeStreamCache, this.collects);
    },
    syncDetLists() {
      const s = this.detSources[this.detSrcIdx] || null;
      const roads = (s && Array.isArray(s.roads)) ? s.roads : [];
      this.detRoads = roads;
      const r = roads[this.detRoadIdx] || roads[0] || null;
      this.detEpisodes = (r && Array.isArray(r.episodes)) ? r.episodes : [];
    },
    restoreCachedDetailSources(anime) {
      const rec = findAnimeStreamCache(this.animeStreamCache, anime);
      if (!rec || !Array.isArray(rec.sources) || !rec.sources.length) return null;
      const ruleMap = {};
      for (let i = 0; i < this.rules.length; i++) {
        const r = this.rules[i];
        if (r && r.name && r.enabled !== false) ruleMap[r.name] = r;
      }
      const hydrated = [];
      for (let i = 0; i < rec.sources.length; i++) {
        const cs = rec.sources[i];
        const rule = ruleMap[cs.ruleName];
        if (!rule || !cs.src) continue;
        hydrated.push({
          key: rule.name + '::' + cs.src,
          label: rule.name,
          rule: rule,
          src: cs.src,
          title: cs.title || '',
          roads: (Array.isArray(cs.roads) && cs.roads.length) ? cs.roads : null,
          chaptersAt: cs.chaptersAt || 0,
          available: !!cs.available,
          speedKBps: cs.speedKBps || 0,
          latencyMs: cs.latencyMs || 0,
          speedText: cs.speedText || '',
          qualityScore: cs.qualityScore || 0,
          bestRoadIdx: cs.bestRoadIdx || 0,
          probeStatus: cs.probeStatus || (cs.available ? 'ok' : 'fail'),
          probeReason: cs.probeReason || ''
        });
      }
      if (!hydrated.length || !hydrated.some((s) => s.available)) return null;
      const sorted = sortSourcesByQuality(hydrated);
      // 刷新 LRU 时间戳并按「追番全部 + 最近 10 部」策略回写
      this.animeStreamCache = pushAnimeStreamCache(this.animeStreamCache, Object.assign({}, rec, { at: Date.now() }), this.collects);
      saveAnimeStreamCache(this.animeStreamCache, this.collects);
      return sorted;
    },
    saveDetailStreamCache(anime, sources) {
      if (!anime || !Array.isArray(sources) || !sources.length) return;
      const aKey = animeProgressKey(anime);
      if (!aKey) return;
      const compact = sources.map((s) => ({
        ruleName: (s.rule && s.rule.name) || s.label,
        src: s.src,
        title: s.title || '',
        available: !!s.available,
        speedKBps: s.speedKBps || 0,
        latencyMs: s.latencyMs || 0,
        speedText: s.speedText || '',
        qualityScore: s.qualityScore || 0,
        bestRoadIdx: s.bestRoadIdx || 0,
        probeStatus: s.probeStatus || (s.available ? 'ok' : 'fail'),
        probeReason: s.probeReason || '',
        chaptersAt: (Array.isArray(s.roads) && s.roads.length) ? (s.chaptersAt || Date.now()) : (s.chaptersAt || 0),
        roads: Array.isArray(s.roads) ? s.roads : []
      }));
      this.animeStreamCache = pushAnimeStreamCache(this.animeStreamCache, {
        animeKey: aKey,
        subjectId: Number(anime.id || anime.subjectId) || 0,
        name: anime.name || anime.nameCn || '',
        nameCn: anime.nameCn || anime.name || '',
        sources: compact,
        at: Date.now()
      }, this.collects);
      saveAnimeStreamCache(this.animeStreamCache, this.collects);
    },
    async probeAndRankDetailSources(candidates, gen) {
      if (!Array.isArray(candidates) || !candidates.length) return;
      this.detProbing = true;
      this._detUserPickedSrc = false;
      this.detSources = candidates.slice();
      this.detSrcIdx = 0;
      this.detRoadIdx = 0;
      this.detRoads = [];
      this.detEpisodes = [];
      this.detPlayIsErr = false;
      this.detPlayStatusText = '首次打开，正在检测可用流与测速 (0/' + candidates.length + ')…';
      this.detStateText = '正在为当前番剧测速，优先展示高带宽低延迟流…';

      const probedMap = {};
      const res = await probeAnimeSources(candidates, {
        concurrency: 2,
        isCancelled: () => this._detGen !== gen,
        onProgress: (done, total, item) => {
          if (this._detGen !== gen || !item) return;
          probedMap[item.key] = item;
          this.detPlayStatusText = '正在检测可用流与测速 (' + done + '/' + total + ')…';
          const merged = candidates.map((c) => probedMap[c.key] || c);
          const ranked = sortSourcesByQuality(merged);
          this.detSources = ranked;
          if (!this._detUserPickedSrc && ranked[0] && ranked[0].available && Array.isArray(ranked[0].roads) && ranked[0].roads.length) {
            this.detSrcIdx = 0;
            this.detRoadIdx = ranked[0].bestRoadIdx || 0;
            this.detStateText = '';
            this.syncDetLists();
          }
        }
      });

      if (this._detGen !== gen) return;
      this.detProbing = false;
      if (!res || res.cancelled || !Array.isArray(res.sources) || !res.sources.length) return;

      this.detSources = res.sources;
      if (res.availableCount > 0) {
        this.saveDetailStreamCache(this.detAnime, res.sources);
      }

      if (res.availableCount > 0) {
        this.detPlayIsErr = false;
        const best = res.sources[0];
        const bestMeta = [best.label, best.speedText, best.latencyMs ? (best.latencyMs + 'ms') : ''].filter(Boolean).join(' · ');
        this.detPlayStatusText = '测速完成：' + res.availableCount + '/' + res.totalCount + ' 可用 · 优选 ' + bestMeta;
      } else {
        this.detPlayIsErr = true;
        this.detPlayStatusText = '未检测到可用直连流，可手动切换源或点击「重测」';
      }

      if (!this._detUserPickedSrc) {
        this.detSrcIdx = 0;
        this.detRoadIdx = (res.sources[0] && res.sources[0].bestRoadIdx) || 0;
        await this.ensureSourceChapters(0);
      }
    },
    onOpenDetail(anime) {
      if (!anime) return;
      const gen = (this._detGen || 0) + 1;
      this._detGen = gen;
      this._detUserPickedSrc = false;
      this.detAnime = Object.assign({}, anime);
      this.detSources = [];
      this.detRoads = [];
      this.detEpisodes = [];
      this.detSrcIdx = 0;
      this.detRoadIdx = 0;
      this.detMatching = false;
      this.detProbing = false;
      this.detPlayStatusText = '';
      this.detPlayIsErr = false;
      this.detResolvingEpIdx = -1;
      this.detStateText = '正在匹配播放源…';
      this.mode = 'detail';
      if (this.detAnime && this.detAnime.cover) {
        this.enqueueCoversFromList([this.detAnime.cover], 1);
      }
      if (anime.id > 0 && !anime.summary) {
        const cachedDet = getDetailFromCache(this.dataCache, anime.id);
        if (cachedDet && cachedDet.item) {
          this.detAnime = Object.assign({}, this.detAnime, cachedDet.item);
        }
        if (!cachedDet || cachedDet.expired) {
          fetchSubjectDetail(anime.id, { bangumiAccel: this.settings.bangumiAccel, imageAccel: this.settings.imageAccel }).then((d) => {
            if (d && d.ok && d.item) {
              this.dataCache = setDetailInCache(this.dataCache, d.item.id, d.item);
              saveDataCache(this.dataCache);
              if (this.detAnime.id === d.item.id) {
                this.detAnime = Object.assign({}, this.detAnime, d.item);
              }
            }
          });
        }
      }
      const cached = this.restoreCachedDetailSources(this.detAnime);
      if (this.detAnime && this.detAnime.cover) {
        this.enqueueCoversFromList([this.detAnime.cover], 1);
      }
      if (cached && cached.length) {
        this.detSources = cached;
        this.detSrcIdx = 0;
        this.detRoadIdx = (cached[0] && cached[0].bestRoadIdx) || 0;
        const best = cached[0];
        if (best && best.available) {
          const bestMeta = [best.label, best.speedText, best.latencyMs ? (best.latencyMs + 'ms') : ''].filter(Boolean).join(' · ');
          this.detPlayStatusText = '已优先加载测速最优流：' + bestMeta;
        }
        this.ensureSourceChapters(0);
        return;
      }
      this.onMatchAllRules(false, gen);
    },
    async onOpenRuleHit(hit) {
      if (!hit) return;
      const gen = (this._detGen || 0) + 1;
      this._detGen = gen;
      this._detUserPickedSrc = false;
      const srcs = Array.isArray(hit.sources) && hit.sources.length
        ? hit.sources.map((s) => ({
            key: s.key,
            label: s.label,
            rule: s.rule,
            src: s.src,
            roads: null,
            speedKBps: s.speedKBps || 0,
            latencyMs: s.latencyMs || 0,
            speedText: s.speedText || ''
          }))
        : (hit.rule ? [{
            key: hit.key,
            label: hit.ruleName + ' · ' + hit.name,
            rule: hit.rule,
            src: hit.src,
            roads: null
          }] : []);
      if (!srcs.length) return;
      this.detAnime = {
        id: 0,
        name: hit.name,
        nameCn: hit.nameCn || hit.name,
        cover: hit.cover || '',
        summary: '聚合播放源：' + srcs.map((s) => s.label).join(' / '),
        score: 0,
        tags: []
      };
      this.detSources = srcs;
      this.detSrcIdx = 0;
      this.detRoadIdx = 0;
      this.detMatching = false;
      this.detProbing = false;
      this.detPlayStatusText = '';
      this.detPlayIsErr = false;
      this.detResolvingEpIdx = -1;
      this.mode = 'detail';
      const cached = this.restoreCachedDetailSources(this.detAnime);
      if (this.detAnime && this.detAnime.cover) {
        this.enqueueCoversFromList([this.detAnime.cover], 1);
      }
      if (cached && cached.length) {
        this.detSources = cached;
        this.detSrcIdx = 0;
        this.detRoadIdx = (cached[0] && cached[0].bestRoadIdx) || 0;
        const best = cached[0];
        if (best && best.available) {
          const bestMeta = [best.label, best.speedText, best.latencyMs ? (best.latencyMs + 'ms') : ''].filter(Boolean).join(' · ');
          this.detPlayStatusText = '已优先加载测速最优流：' + bestMeta;
        }
        await this.ensureSourceChapters(0);
        return;
      }
      await this.probeAndRankDetailSources(srcs, gen);
    },
    async onResumeHistory(h) {
      if (!h) return;
      const gen = (this._detGen || 0) + 1;
      this._detGen = gen;
      this._detUserPickedSrc = true;
      const rawCover = h.cover || this.findFallbackCover(h);
      this.detAnime = {
        id: h.subjectId || 0,
        name: h.name,
        nameCn: h.nameCn || h.name,
        cover: rawCover || '',
        summary: '',
        tags: []
      };
      if (rawCover) this.enqueueCoversFromList([rawCover], 1);
      const cachedSources = this.restoreCachedDetailSources(this.detAnime);
      if (cachedSources && cachedSources.length) {
        const matchIdx = cachedSources.findIndex((s) =>
          ((s.rule && s.rule.name) === h.ruleName || s.label === h.ruleName) &&
          (!h.sourceSrc || s.src === h.sourceSrc)
        );
        if (matchIdx >= 0) {
          this.detSources = cachedSources;
          this.detSrcIdx = matchIdx;
          this.detRoadIdx = h.roadIdx || 0;
          this.detMatching = false;
          this.detProbing = false;
          this.detPlayStatusText = '';
          this.detPlayIsErr = false;
          this.mode = 'detail';
          await this.ensureSourceChapters(matchIdx);
          this.onPlayEpisode(h.epIdx || 0);
          return;
        }
      }
      const rule = this.rules.find((x) => x.name === h.ruleName) || this.rules[0];
      if (!rule) return;
      this.detSources = [{
        key: rule.name + '::' + h.sourceSrc,
        label: rule.name,
        rule: rule,
        src: h.sourceSrc,
        roads: null
      }];
      this.detSrcIdx = 0;
      this.detRoadIdx = h.roadIdx || 0;
      this.detMatching = false;
      this.detProbing = false;
      this.detPlayStatusText = '';
      this.detPlayIsErr = false;
      this.mode = 'detail';
      await this.ensureSourceChapters(0);
      this.onPlayEpisode(h.epIdx || 0);
    },
    onBackFromDetail() {
      this._detGen = (this._detGen || 0) + 1;
      this._playGen = (this._playGen || 0) + 1;
      this.detMatching = false;
      this.detProbing = false;
      this.detResolvingEpIdx = -1;
      this.detPlayStatusText = '';
      this.mode = 'browse';
    },
    onRematchDetail() {
      const gen = (this._detGen || 0) + 1;
      this._detGen = gen;
      this.onMatchAllRules(true, gen);
    },
    async onMatchAllRules(force, genOpt) {
      if ((this.detMatching || this.detProbing) && !force) return;
      const gen = genOpt || ((this._detGen || 0) + 1);
      this._detGen = gen;
      const kw = String((this.detAnime && (this.detAnime.nameCn || this.detAnime.name)) || '').trim();
      if (!kw) return;
      this.detMatching = true;
      this.detProbing = false;
      this.detPlayStatusText = '';
      this.detPlayIsErr = false;
      this.detStateText = '正在各规则源搜索「' + kw + '」…';
      this.detSources = [];
      this.detRoads = [];
      this.detEpisodes = [];
      const enabled = this.rules.filter((r) => r.enabled !== false);
      const hits = [];
      await Promise.all(enabled.map(async (rule) => {
        let res = await searchByRule(rule, kw);
        if (this._detGen !== gen) return;
        if ((!res || !res.ok || !res.items.length) && this.detAnime.name && this.detAnime.name !== kw) {
          res = await searchByRule(rule, this.detAnime.name);
        }
        if (this._detGen !== gen) return;
        if (res && res.ok && res.items.length) {
          const top = res.items[0];
          hits.push({
            key: rule.name + '::' + top.src,
            label: rule.name,
            rule: rule,
            src: top.src,
            title: top.name,
            roads: null
          });
        }
      }));
      if (this._detGen !== gen) return;
      this.detMatching = false;
      if (!hits.length) {
        const offSrc = this.buildOfflineCacheSource();
        if (offSrc) {
          this.detSources = [offSrc];
          this.detSrcIdx = 0;
          this.detRoadIdx = 0;
          this.detStateText = '';
          this.detPlayIsErr = false;
          this.detPlayStatusText = '当前离线模式，已加载本地缓存剧集';
          this.syncDetLists();
          return;
        }
        this.detSources = [];
        this.detStateText = '已启用规则源均未搜到该番剧，请到「搜索」页手动搜索或同步规则';
        return;
      }
      await this.probeAndRankDetailSources(hits, gen);
    },
    buildOfflineCacheSource() {
      const eps = listCachedEpisodesForAnime(this.videoCacheList, this.detAnime);
      if (!eps.length) return null;
      return {
        key: 'offline::cache',
        label: '本地缓存',
        rule: { name: '本地缓存' },
        src: 'offline',
        roads: [{
          name: '已缓存剧集 (' + eps.length + ')',
          episodes: eps.map((vc) => ({
            epIdx: Number(vc.epIdx) || 0,
            name: vc.epName || ('第' + ((Number(vc.epIdx) || 0) + 1) + '集'),
            url: toFilePlayUrl(vc.localPath)
          }))
        }],
        available: true,
        speedKBps: 0,
        latencyMs: 0,
        speedText: '本地秒播',
        bestRoadIdx: 0
      };
    },
    async ensureSourceChapters(idx) {
      const s = this.detSources[idx];
      if (!s) return;
      if (Array.isArray(s.roads) && s.roads.length) {
        this.detStateText = '';
        this.syncDetLists();
        const age = Date.now() - (Number(s.chaptersAt) || 0);
        if (s.rule && s.src && s.src !== 'offline' && age > CHAPTER_CACHE_TTL_MS) {
          this.refreshSourceChaptersInBg(idx, this._detGen);
        }
        return;
      }
      if (Array.isArray(s.roads)) {
        this.detStateText = '该源暂无可用选集';
        this.syncDetLists();
        return;
      }
      this.detStateText = '正在获取「' + s.label + '」选集列表…';
      const r = await fetchChaptersByRule(s.rule, s.src);
      if (r.ok && r.roads.length) {
        s.roads = r.roads;
        s.chaptersAt = Date.now();
        this.detRoadIdx = Math.min(this.detRoadIdx || 0, r.roads.length - 1);
        this.detStateText = '';
        this.saveDetailStreamCache(this.detAnime, this.detSources);
      } else {
        const offSrc = this.buildOfflineCacheSource();
        if (offSrc && !this.detSources.some((x) => x.key === 'offline::cache')) {
          this.detSources = this.detSources.concat([offSrc]);
          this.detSrcIdx = this.detSources.length - 1;
          this.detRoadIdx = 0;
          this.detStateText = '';
          this.detPlayIsErr = false;
          this.detPlayStatusText = '在线列表获取失败，已切换本地缓存剧集';
          this.syncDetLists();
          return;
        }
        s.roads = [];
        this.detStateText = r.message || '该源选集解析失败，请切换其他规则源';
      }
      this.syncDetLists();
    },
    async refreshSourceChaptersInBg(idx, gen) {
      const s = this.detSources[idx];
      if (!s || !s.rule || !s.src || s.src === 'offline') return;
      try {
        const r = await fetchChaptersByRule(s.rule, s.src);
        if (this._detGen !== gen) return;
        if (r && r.ok && Array.isArray(r.roads) && r.roads.length) {
          s.roads = r.roads;
          s.chaptersAt = Date.now();
          if (this.detSrcIdx === idx) this.syncDetLists();
          this.saveDetailStreamCache(this.detAnime, this.detSources);
        }
      } catch (e) {}
    },
    async onPickDetSource(idx) {
      this._detUserPickedSrc = true;
      this.detSrcIdx = idx;
      this.detRoadIdx = (this.detSources[idx] && this.detSources[idx].bestRoadIdx) || 0;
      this.detPlayStatusText = '';
      await this.ensureSourceChapters(idx);
    },
    onPickDetRoad(idx) {
      this.detRoadIdx = idx;
      this.detPlayStatusText = '';
      this.syncDetLists();
    },
    onToggleDetCacheMode() {
      this.detCacheMode = !this.detCacheMode;
      this.detPlayIsErr = false;
      this.detPlayStatusText = this.detCacheMode ? '已切换到缓存模式：点击任意剧集后台下载' : '';
    },
    episodeBtnStyle(ei, ep) {
      if (this.detResolvingEpIdx === ei) return this.theme.s.chipOn;
      const vc = findCachedEpisode(this.videoCacheList, this.detAnime, ei, ep && ep.name);
      if (vc && vc.status === 'done') return this.theme.s.statusPill;
      if (vc && vc.status === 'downloading') return this.theme.s.btnTonal;
      return this.theme.s.card;
    },
    episodeBtnLabel(ei, ep) {
      const base = (ep && ep.name) || ('第' + (ei + 1) + '集');
      const vc = findCachedEpisode(this.videoCacheList, this.detAnime, ei, base);
      if (!vc) return base;
      if (vc.status === 'done') return base + ' · 已缓存';
      if (vc.status === 'downloading') {
        if (vc.segTotal > 0) return base + ' · ' + Math.round((vc.segDone * 100) / vc.segTotal) + '%';
        if (vc.bytesTotal > 0) return base + ' · ' + Math.round((vc.bytesDone * 100) / vc.bytesTotal) + '%';
        return base + ' · 缓存中';
      }
      if (vc.status === 'error') return base + ' · 失败';
      return base;
    },
    onTapEpisode(ei) {
      if (this.detCacheMode) this.onCacheEpisode(ei);
      else this.onPlayEpisode(ei);
    },
    videoCacheItemSub(vc) {
      if (!vc) return '';
      if (vc.status === 'done') return '已缓存 · ' + formatBytes(vc.bytesDone || vc.bytesTotal) + (vc.ruleName ? (' · ' + vc.ruleName) : '');
      if (vc.status === 'downloading') {
        const pct = vc.segTotal > 0
          ? Math.round((vc.segDone * 100) / vc.segTotal) + '% (' + vc.segDone + '/' + vc.segTotal + ')'
          : (vc.bytesTotal > 0 ? Math.round((vc.bytesDone * 100) / vc.bytesTotal) + '%' : formatBytes(vc.bytesDone));
        return '下载中 ' + pct + (vc.speedKBps > 0 ? (' · ' + vc.speedKBps + ' KB/s') : '');
      }
      return '缓存失败' + (vc.error ? ('：' + vc.error) : '');
    },
    async onClearDataCache() {
      this.dataCache = await clearDataCache();
      this.coverCache = await clearCoverCache(this.coverCache);
      this._coverQueuedSet = {};
      this.dataCacheClearedNote = '已清理';
      setTimeout(() => { this.dataCacheClearedNote = ''; }, 2000);
    },
    async onOpenCachedVideo(vc) {
      if (!vc || vc.status !== 'done' || !vc.localPath) return;
      const playUrl = toFilePlayUrl(vc.localPath);
      const title = ((vc.nameCn || vc.name) || '离线缓存') + ' · ' + vc.epName;
      launchBuiltinPlayer(playUrl, title, {});
    },
    async onDeleteVideoCache(cacheId) {
      if (!this._dlJobs) this._dlJobs = {};
      const job = this._dlJobs[cacheId];
      if (job && job.mod && typeof job.mod.cancelDownload === 'function') {
        try { job.mod.cancelDownload(job.jobId); } catch (e) {}
        delete this._dlJobs[cacheId];
      }
      const target = this.videoCacheList.find((x) => x.cacheId === cacheId);
      if (target) await removeVideoCacheItem(target);
      this.videoCacheList = this.videoCacheList.filter((x) => x.cacheId !== cacheId);
      saveVideoCache(this.videoCacheList);
    },
    async onClearVideoCache() {
      if (!this._dlJobs) this._dlJobs = {};
      const mod = await loadHttpJson();
      const ids = Object.keys(this._dlJobs);
      for (let i = 0; i < ids.length; i++) {
        const j = this._dlJobs[ids[i]];
        if (j && j.mod && typeof j.mod.cancelDownload === 'function') {
          try { j.mod.cancelDownload(j.jobId); } catch (e) {}
        }
      }
      this._dlJobs = {};
      for (let i = 0; i < this.videoCacheList.length; i++) {
        await removeVideoCacheItem(this.videoCacheList[i], mod);
      }
      this.videoCacheList = [];
      saveVideoCache([]);
    },
    ensureDlPolling() {
      if (this._dlPollTimer) return;
      this._dlPollTimer = setInterval(() => this.pollDownloadJobs(), 600);
    },
    pollDownloadJobs() {
      if (!this._dlJobs) return;
      const ids = Object.keys(this._dlJobs);
      if (!ids.length) {
        clearInterval(this._dlPollTimer);
        this._dlPollTimer = 0;
        return;
      }
      let dirty = false;
      const nextList = this.videoCacheList.slice();
      for (let i = 0; i < ids.length; i++) {
        const cacheId = ids[i];
        const job = this._dlJobs[cacheId];
        if (!job || !job.mod || typeof job.mod.downloadStatus !== 'function') continue;
        const st = job.mod.downloadStatus(job.jobId);
        if (!st) continue;
        const idx = nextList.findIndex((x) => x.cacheId === cacheId);
        if (idx < 0) {
          delete this._dlJobs[cacheId];
          continue;
        }
        const cur = nextList[idx];
        if (st.state === 'running') {
          nextList[idx] = Object.assign({}, cur, {
            status: 'downloading',
            bytesDone: st.bytesDone || 0,
            bytesTotal: st.bytesTotal || 0,
            segDone: st.segDone || 0,
            segTotal: st.segTotal || cur.segTotal || 0,
            speedKBps: st.speedKBps || 0
          });
          dirty = true;
        } else if (st.state === 'done') {
          delete this._dlJobs[cacheId];
          nextList[idx] = Object.assign({}, cur, {
            status: 'done',
            localPath: st.localPath || cur.localPath,
            bytesDone: st.bytesDone || cur.bytesDone || 0,
            bytesTotal: st.bytesDone || cur.bytesTotal || 0,
            segDone: st.segDone || cur.segTotal || 0,
            speedKBps: 0,
            error: '',
            at: Date.now()
          });
          dirty = true;
          saveVideoCache(nextList);
        } else {
          delete this._dlJobs[cacheId];
          if (st.state === 'cancelled') {
            nextList.splice(idx, 1);
          } else {
            nextList[idx] = Object.assign({}, cur, {
              status: 'error',
              speedKBps: 0,
              error: st.error || '下载失败'
            });
          }
          dirty = true;
          saveVideoCache(nextList);
        }
      }
      if (dirty) this.videoCacheList = nextList;
    },
    async onCacheEpisode(epIdx) {
      const src = this.detCurrentSource;
      if (!src || !Array.isArray(src.roads) || !src.roads.length) return;
      const road = src.roads[this.detRoadIdx] || src.roads[0];
      const ep = road && road.episodes && road.episodes[epIdx];
      if (!ep) return;

      const existing = findCachedEpisode(this.videoCacheList, this.detAnime, epIdx, ep.name);
      if (existing && existing.status === 'done') {
        await this.onDeleteVideoCache(existing.cacheId);
        this.detPlayIsErr = false;
        this.detPlayStatusText = '已删除 ' + ep.name + ' 的离线缓存';
        return;
      }
      if (existing && existing.status === 'downloading') {
        await this.onDeleteVideoCache(existing.cacheId);
        this.detPlayIsErr = false;
        this.detPlayStatusText = '已取消 ' + ep.name + ' 的离线缓存';
        return;
      }

      this.detResolvingEpIdx = epIdx;
      this.detPlayIsErr = false;
      this.detPlayStatusText = (existing && existing.status === 'error' && existing.error)
        ? ('上次失败（' + existing.error + '），正在重试 ' + ep.name + '…')
        : ('正在解析 ' + ep.name + ' 离线缓存地址…');
      const started = await startEpisodeOfflineDownload({
        anime: this.detAnime,
        source: src,
        epIdx: epIdx,
        epName: ep.name,
        epUrl: ep.url
      });
      this.detResolvingEpIdx = -1;
      if (!started || !started.ok) {
        this.detPlayIsErr = true;
        this.detPlayStatusText = (started && started.message) || '启动离线缓存失败';
        return;
      }
      if (!this._dlJobs) this._dlJobs = {};
      this._dlJobs[started.record.cacheId] = { jobId: started.jobId, mod: started.mod };
      this.videoCacheList = [started.record].concat(this.videoCacheList.filter((x) => x.cacheId !== started.record.cacheId));
      saveVideoCache(this.videoCacheList);
      this.ensureDlPolling();
      this.detPlayIsErr = false;
      this.detPlayStatusText = '已加入离线缓存队列：' + ep.name;
    },
    async onPlayEpisode(epIdx) {
      const src = this.detCurrentSource;
      if (!src || !Array.isArray(src.roads) || !src.roads.length) return;
      const road = src.roads[this.detRoadIdx] || src.roads[0];
      const ep = road && road.episodes && road.episodes[epIdx];
      if (!ep) return;

      const targetEpIdx = (ep && typeof ep.epIdx === 'number') ? ep.epIdx : epIdx;
      const cachedEp = findCachedEpisode(this.videoCacheList, this.detAnime, targetEpIdx, ep.name);
      if (cachedEp && cachedEp.status === 'done' && cachedEp.localPath) {
        const animeTitle = (this.detAnime && (this.detAnime.nameCn || this.detAnime.name)) || '番剧播放';
        const launched = launchBuiltinPlayer(toFilePlayUrl(cachedEp.localPath), animeTitle + ' · ' + ep.name, {});
        this.detPlayIsErr = !(launched && launched.ok);
        this.detPlayStatusText = (launched && launched.ok) ? ('已使用内置播放器播放缓存：' + ep.name) : ((launched && launched.message) || '离线播放失败');
        return;
      }

      const gen = (this._playGen || 0) + 1;
      this._playGen = gen;
      this.detResolvingEpIdx = epIdx;
      this.detPlayIsErr = false;
      this.detPlayStatusText = '正在解析 ' + ep.name + ' 播放流…';

      let chosenRoadIdx = this.detRoadIdx;
      let chosenEp = ep;
      let resolved = await resolveEpisodeStream(src.rule, ep.url);
      if (this._playGen !== gen) return;

      const checkPlayable = async (st) => {
        if (!st || !st.ok || !st.url) return { ok: false, reason: (st && st.message) || '流解析失败' };
        try {
          const spd = await Promise.race([
            measureStreamSpeed(st.url, { 'User-Agent': st.userAgent || '', Referer: st.referer || '' }),
            new Promise((resolve) => setTimeout(() => resolve({ ok: true }), 3500))
          ]);
          if (spd && !spd.ok && spd.mediaKind) {
            return { ok: false, reason: spd.reason || '异常伪装流，播放器不支持' };
          }
        } catch (e) {}
        return { ok: true };
      };

      let rejectedReason = '';
      if (resolved && resolved.ok && resolved.url) {
        const chk = await checkPlayable(resolved);
        if (this._playGen !== gen) return;
        if (!chk.ok) {
          rejectedReason = chk.reason;
          resolved = { ok: false, message: chk.reason };
        }
      }

      // 当前线路解析失败或为异常伪装流时，自动顺序回退尝试同源其他线路
      if ((!resolved || !resolved.ok || !resolved.url) && src.roads.length > 1) {
        for (let r = 0; r < src.roads.length; r++) {
          if (r === this.detRoadIdx) continue;
          const altEp = src.roads[r] && src.roads[r].episodes && src.roads[r].episodes[epIdx];
          if (!altEp || !altEp.url) continue;
          this.detPlayStatusText = (rejectedReason ? (rejectedReason + '，') : '') + '正在尝试线路「' + src.roads[r].name + '」…';
          const altRes = await resolveEpisodeStream(src.rule, altEp.url);
          if (this._playGen !== gen) return;
          const altChk = await checkPlayable(altRes);
          if (this._playGen !== gen) return;
          if (altRes && altRes.ok && altRes.url && altChk.ok) {
            resolved = altRes;
            chosenRoadIdx = r;
            chosenEp = altEp;
            this.detRoadIdx = r;
            src.bestRoadIdx = r;
            this.syncDetLists();
            break;
          }
        }
      }

      if (!resolved || !resolved.ok || !resolved.url) {
        this.detResolvingEpIdx = -1;
        this.detPlayIsErr = true;
        this.detPlayStatusText = (resolved && resolved.message) || '流解析失败，请切换线路或规则源';
        return;
      }

      const animeTitle = (this.detAnime && (this.detAnime.nameCn || this.detAnime.name)) || '番剧播放';
      const fullTitle = animeTitle + ' · ' + chosenEp.name;

      // 记录观看历史（保留全部「在看」追番 + 最近观看 10 部）
      const animeKey = animeProgressKey({
        subjectId: (this.detAnime && this.detAnime.id) || 0,
        name: (this.detAnime && this.detAnime.name) || animeTitle,
        nameCn: animeTitle,
        key: src.rule.name + '::' + src.src
      });
      this.historyRaw = pushHistory(this.historyRaw, {
        key: animeKey,
        animeKey: animeKey,
        subjectId: (this.detAnime && this.detAnime.id) || 0,
        name: (this.detAnime && this.detAnime.name) || animeTitle,
        nameCn: animeTitle,
        cover: (this.detAnime && this.detAnime.cover) || '',
        ruleName: src.rule.name,
        sourceSrc: src.src,
        roadIdx: chosenRoadIdx,
        epIdx: epIdx,
        epName: chosenEp.name,
        epUrl: chosenEp.url,
        positionMs: 0,
        durationMs: resolved.durationMs || 0
      }, this.collects);
      saveHistory(this.historyRaw, this.collects);

      // 在线播放：同步蓝牙 A2DP / 扬声器音频路由并拉起系统视频播放器（8001661999525016）
      this.detPlayStatusText = '正在拉起系统播放器…';
      const launched = await playWithSystemPlayer(resolved.url, fullTitle, {
        videoRef: this.$refs.sysAudioBridge
      });
      if (this._playGen !== gen) return;
      this.detResolvingEpIdx = -1;
      if (launched && launched.ok) {
        this.detPlayIsErr = false;
        this.detPlayStatusText = '已拉起系统播放器：' + chosenEp.name;
      } else {
        this.detPlayIsErr = true;
        this.detPlayStatusText = (launched && launched.message) || '拉起系统播放器失败';
      }
    }
  }
};
</script>

<style lang="less">
@import '../../styles/base.less';
</style>
