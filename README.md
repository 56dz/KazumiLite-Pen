# KazumiLite-Pen

面向有道词典笔多机型（**X6 Pro / X7 Pro / X7 / P5**）的 **Kazumi** 轻量化追番客户端，基于 **Falcon / QuickJS** 构建，提供圆角磨砂玻璃（Frosted Glass）UI、完整 Kazumi 规则解析引擎与有道系统播放器硬解播放。

## 核心特性

- **番剧发现与时间表**
  - 每日放送时间表（支持 Bangumi 镜像与直连兜底 + 自动重试）
  - 热门/分类推荐番剧流与详情页（评分、排名、标签、简介、追番状态）
- **Kazumi 规则引擎与 QuickJS 沙箱**
  - 内置并支持在线同步 [Predidit/KazumiRules](https://github.com/Predidit/KazumiRules)（GitCode 镜像 / GitHub）
  - 支持 `api`（JSONPath）与 `xpath`（HTML 轴/并集）双模式搜索与章节解析
  - 跨规则源搜索结果自动按番名聚合去重，展示多播放源数量与封面
  - 支持 MacCMS `player_aaaa` / `/static/player/<from>.js`、`iframe` 递归追踪、Packer 解包、`#EXTM3U` 最优码率挑选与 QuickJS 轻量 DOM/播放器沙箱解析
  - 规则源可用性/延迟/速率测速探针与自动排序
- **系统播放器与音频路由（v1.1.0）**
  - 统一拉起有道系统视频播放器（`falcon://8001661999525016/index`）进行硬件解码播放
  - 起播前自动查询已连接 A2DP 蓝牙耳机 MAC，并通过隐藏 `<video>` 桥接同步蓝牙/扬声器音频路由
- **追番收藏与观看历史**
  - 支持「在看 / 想看 / 看过 / 搁置 / 抛弃」五态收藏
  - 自动保留全部「在看」番剧与最近观看的 10 部番剧历史及分集进度
- **圆角磨砂玻璃多主题 UI**
  - 三种背景模式（OLED 黑 / 深空灰 / 浅雾白）× 三档磨砂通透度（轻雾 / 标准 / 深邃）× 6 种主题色
- **原生网络模块 `libjsapi_httpjson.so`**
  - 基于 `libcurl` 实现异步非阻塞 HTTP/HTTPS 请求，强制 IPv4 解析与 TLS 1.2 握手，避免阻塞 QuickJS 主线程
  - 已同步多机型 ABI 目录：`libs/libjsapi_httpjson.so`、`arm64`、`arm64-y01`、`arm64-y01_1`、`arm64-y02`、`arm64-y02_1`

## 机型适配与测试状态

| 机型 | 逻辑分辨率 | 面板分辨率 | SKU 目录 | 测试状态 |
|---|---|---|---|---|
| **X6 Pro** | `960x266` | `480x960` | `arm64` | 真机实测：安装、启动、磨砂 UI、时间表与封面加载通过 |
| **P5** | `960x266` | `960x480` | `arm64` | `dictpen-vm` 实测：安装、启动、磨砂 UI 首屏渲染通过 |
| **X7** | `960x266` | `960x266` | `arm64-y01` | `dictpen-vm` 实测：安装与命令启动返回成功 |
| **X7 Pro** | `936x280` | `936x280` | `arm64-y02` | 布局单测通过（VM 启动待进一步验证） |

## 开发、测试与打包

```powershell
# 1. 运行单元测试（多机型布局、主题、规则/XPath/沙箱、历史保留、系统播放器调用）
cd KazumiLite
..\env\node18\node-v18.20.8-win-x64\node.exe --no-warnings --loader ./test/esm-loader.mjs test/run.mjs

# 2. 打包 QuickJS AMR（需在工作区 env 环境下执行）
..\env\node18\node-v18.20.8-win-x64\node.exe ..\env\node_modules\aiot-vue-cli\src\cli.js -q -p

# 3. 推送并安装到词典笔
..\env\adb\adb.exe push 8002026120200001.1_1_0.amr /tmp/app.amr
..\env\adb\adb.exe shell "miniapp_cli install /tmp/app.amr && miniapp_cli start 8002026120200001 index"
```

## 开源协议

本项目基于 [GNU General Public License v3.0](LICENSE) 开源。规则格式与数据源生态致谢 [Predidit/Kazumi](https://github.com/Predidit/Kazumi)。
