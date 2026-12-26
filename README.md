# Lobuddy

浊蒂桌宠陪伴的桌面个人助手，使用 **Electron + React + TypeScript + SQLite + DSH**。启动时只显示桌宠。点它就能发指令、粘贴图片或开始语音，打开小屋可以看手账、管理记忆和调整陪伴方式。

[![浊蒂实机画面，转身、持杖说话与敲键盘](docs/art/skadi/tide-actions.webp)](docs/art/skadi/tide-preview.mp4)

[看她转一圈](docs/art/skadi/tide-preview.mp4)　·　[实机三视图与五档键盘](docs/art/skadi/README.md)

当前为 macOS Apple Silicon（macOS 14+）发布候选。默认开发、检查、打包和运行不调用 Python。真人十轮、耳机与扬声器回声、完整语音长稳和最终发布验收仍单独记录，不能把自动检查通过视为全部体验验收通过。

## 从桌宠开始

- **指令胶囊**。单击桌宠或按 `⌘⌥Space`。按回车发送，按 `Shift+Enter` 换行。点左侧加号展开阅读和「最近对话」，也可以直接粘贴图片。草稿在轻收起后保留，切换会话时清空。
- **收起与授权**。按 `Esc` 或点击外部收起并结束语音。系统文件选择和麦克风许可窗口可临时接管焦点。电脑接管及外部 MCP 仍按原策略逐次确认。审批框中按 `Esc` 拒绝本次操作，失焦不会自动授权。
- **小屋**。按 `⌘⌥L` 打开今日手账。也可以从托盘菜单或桌宠微菜单直达四个空间。若系统快捷键已被占用，仍可使用鼠标入口。

| 入口 | 可以做什么 |
|---|---|
| 今日手账 | 查看电脑足迹、当日兴趣简报和历史日报，管理关注、任务进度与通知 |
| 陪伴记忆 | 查看纪念物时间轴、相伴天数、长期关注、项目与能力，回看手账，纠正或忘记记忆 |
| 桌宠与感官 | 切换停靠和听歌律动，预览 3D 外观与五档键盘，设置专注和桌面感知 |
| 桌面联机 | 查看「桌面串门」的未连接状态。当前未开放连接、邀请或设备发现 |
| 底部设置 | 常规设置默认展开。「高级能力」内可配置 DSH 与搜索密钥、语音、电脑接管、外部 MCP、Jev、自我进化、更新与诊断 |

侧栏底部可选择潮汐圣域、赤色剧场或深海渊潮，也可以随时间自动切换。经典外观仍保留在「桌宠与感官」。

## 桌宠与感官

从托盘、桌宠右键菜单或小屋的「桌宠与感官」切换停靠方式。悬停时也可以用快捷条上的停靠按钮轮换。

- **自由**保留上次拖放位置，允许桌面闲逛。
- **贴边**让桌宠抓住屏幕左边或右边。拖回屏幕中间会恢复自由停靠。
- **窗口顶栏**让桌宠坐到活动窗口上沿靠右的位置。它通过 macOS 辅助功能读取窗口位置和尺寸，不读取标题或控件内容。上方空间不足、应用受保护或没有可用几何时回到屏幕边角。全屏时尽量移至空闲屏幕，没有安全位置时暂时隐去。打开胶囊会暂停跟随。

「听歌律动」默认开启，可在同一处关闭。macOS 14.2 及以上通过 [Core Audio](https://developer.apple.com/documentation/coreaudio/kaudioprocesspropertyisrunningoutput) 识别常见播放器和浏览器的音频输出。浏览器中的视频或持续打开的静音流也可能触发律动。系统不支持或无法读取时保持安静。这项感知不采集音频、不读取曲名，也不保存或上传播放状态。打字、说话、专注和勿扰优先。打开系统「减弱动态效果」后，手杖只保留静态微光。

3D 桌宠的光线随本地时段变化。在允许使用活动记录、相处学习和后台学习时，到了设定的休息时间还在活动会出现热茶和小灯。灯和茶不计入奖励。

「陪伴记忆」按近 90 个本地日期重新计算纪念物。活跃满一分钟、敲击满 30 键或完成一次专注即可计入相伴日。连续相伴 7 天和 30 天会得到徽章与星辉，单日敲击满 7,000 键会出现金键帽，现存专注记忆累计满 100 分钟会出现沙漏。时间轴可回看对应日期已生成的手账。来源失效、被遗忘或不再获准使用时，纪念物会随之调整。已归档的手账可以保留，不能单独解锁纪念物。

## 每日手账怎样生成

手账按本地日期归档。总结会结合活动统计和当天收录的至多五条高相关兴趣动态。服务按相关度筛选，跳过已忽略、静音或停用的来源，去重并过滤敏感文本。兴趣部分只把脱敏标题和来源作为不可信只读数据交给 DSH，排除正文、链接和关注配置。总结无工具权限，不额外搜索或改变已读状态。

同一天最多发起一次模型总结。手动提前生成成功后，定时归档和重启会复用该份模型手账，首页的今日足迹和简报仍可更新。模型忙、未配置或补录往日时使用本地整理。已发起的请求即使超时或返回无效内容也不自动重试。右上角可调整采集范围与归档时间。

## 悄悄适应

正常聊天、做事即可。你拿来初稿，Lobuddy 下次会先看已有进展。试过还卡着，它会优先换个办法。你当下的要求优先，无需打分或写复盘。

相处学习和后台学习都开启时，Lobuddy 从新的前台对话和已核验的任务中提取线索。同一项目、同一话题最近五个有记录的日期里，至少三天出现同一种做法，才会逐渐形成习惯。它不会据此判断你的能力或满意度。

说“接着昨天的来吧”时，它可以找回同一项目里明确留下的选择和下一步。多个话题冲突时不猜，超过 30 天的旧事需要主动点名。空闲时按不同日期梳理进展，完成或搁置后停止续接。细节按需从来源取用，不额外请求模型。

在同一项目里，跨至少三个日期、两个话题的经历，才可能让伙伴逐渐偏向一种做法或兴趣。只看近三年内最近 16 个有线索的日子，近期权重更高。偏好接近时不做判断。

在 **陪伴记忆 → 相处记录** 可以查看或忘记。旧笔记保留在本机和对应备份里。忘记记录会保留聊天，删除来源对话会一起清掉相关记录。暂停学习期间不新增记录，也不把建议带入回答。

在 **桌宠与感官 → 桌面感知与陪伴** 可开启「学习工作节奏」。它默认关闭，需要允许活动分类、日常关怀和相处学习。节奏记录只在本机保留近 28 天的编程或写作类别、日期、时段和约略时长。相似的工作积累三天后，它会等你停下来再偶尔递来草稿，每天至多一次。关闭这个开关即清除节奏记录。

## 开发

使用 Node 24（需要内置 `node:sqlite`），在仓库根目录操作：

```sh
npm ci
npm run setup:native
npm run build:packages
npm run --workspace @lobuddy/dsh-bridge build
npm run --workspace lobuddy-desktop build
npm start
```

只有一个根 `package-lock.json`。`.npmrc` 禁止安装脚本，`setup:native` 仅安装锁定的 Electron 分发物；SQLite、ONNX、sharp 和 DSH 使用原生二进制。开发模型配置可放在本机 `.env`（参考 `.env.example`），不要提交密钥。应用设置提供受系统保护的凭据入口；开发 `.env` 不随包分发。

首次使用开发环境的真实 DSH 引擎，先运行 `npm run --workspace @lobuddy/runtime-qualification build`，再运行 `node qualification/ts-runtime/dist/download-assets.js .local-upgrade/ts-assets --runtime-only` 下载并校验锁定的运行时。无需全局 DSH 或 Python。语音模型在应用设置中由用户明确下载；未下载时文字功能可用。旧 faster-whisper 模型不能直接供 ONNX 使用。

## 工程结构

| 路径 | 职责 |
|---|---|
| `desktop/` | React 桌宠与管理界面、受限 preload、Electron 窗口/凭据/进程管理 |
| `packages/contracts/` | RPC 方法、事件、配置与持久化数据的 Zod 校验和 TS 类型 |
| `packages/domain/` | 纯业务规则、状态机、日期/时区、记忆规则与工作流定义 |
| `packages/service/` | 独立业务进程，SQLite 唯一写入者、任务治理、记忆、学习与调度 |
| `packages/speech/` | 独立 Silero VAD / Whisper small ONNX q8 语音进程 |
| `bridge/dsh/` | 锁定 DSH 的受控插件桥，HTTP 命令与 SSE 事件 |
| `qualification/ts-runtime/` | 固定运行时/模型来源、哈希、许可证与原生验证工具 |
| `migration/` | 冻结旧行为样例及逐项迁移去向 |
| `reports/` | 实际验证结果和未关闭门槛 |

数据流是 React → preload → Electron → MessagePort → TS 业务进程 → DSH／Fish／Jev。业务进程写 SQLite；原始麦克风音频只在内存中进入本地语音进程。转写文字交给配置的模型服务，回复文字交给 Fish 合成；它仍是联网助手。

工具执行须经过路径、网络、预算与审批边界；未知写入结果不自动重放。工作流晋升仅改变受控工作方式，不扩大授权，也不允许模型修改评测规则或应用源码。学习状态、来源与回退可在管理界面查询。

## 验证和打包

`node desktop/tests/continuity-live.cjs` 在隔离资料库内重放合成的 90 天经历，默认不联网。手动加 `--live-pair` 会用现有 DSH 配置提交两次短问答，可能计费。需要先获得授权。加 `--choice` 可比较新旧伙伴对同一个开放问题的自主选择。

`npm run test:growth` 使用编译后的桌面应用、临时资料库、合成对话和模拟钥匙串，检查主窗口与快捷窗口、免反馈的任务学习、旧笔记和遗忘。先运行 `npm run check` 构建应用。测试打包版时可以设置 `LOBUDDY_PACKAGE` 指向应用的绝对路径。

完成构建和锁定的 DSH 运行时准备后，`npm run test:journal` 和 `npm run test:pet-first` 在临时 HOME、应用副本、资料库和 Chromium 配置中运行 Electron。两者使用模拟钥匙串及本机回环模型服务。前者检查定时日报、脱敏内容、重启复用和停止引用。后者检查冷启动、胶囊、四空间、草稿、图片、审批和设备权限。本机已有锁定的识别资产时，还会用静音虚拟输入检查本地 ONNX 的采集和释放。缺少资产时会明确报告跳过。

`npm run test:pet-senses` 使用隔离的 Electron 窗口和合成活动记录，检查跨屏停靠、胶囊锚点、律动让位、实际绘制帧率和纪念物撤回。测试对独立空白窗口做无提示的辅助功能探测。无法取得几何时使用该测试窗的原生位置和大小。前台应用身份、全屏状态、媒体和按键输入由测试提供。

`npm run test:courtyard` 只验证保留的加密链路和历史兼容逻辑。旧 2D 小院没有运行入口。

```sh
npm run check
npm run check:retirement
npm run test:journal
npm run test:pet-first
npm run test:pet-senses
npm run test:growth
npm run test:courtyard
npm run test:integration
npm run test:desktop
npm run package:mac
npm run verify:package
npm run test:soak
npm run test:voice-soak
```

`check` 不使用模型凭据；原生桌面真实模型检查需要本机配置。长稳默认分别计满 7200 秒，隐藏窗口会按设计结束语音；中断不能按累计时长判通过。打包生成本机临时签名的 arm64 `.app`，通过深度完整性校验后再替换输出。未使用开发者证书，未经苹果公证。路径写在 `desktop/release/latest.txt`。包包含 Electron、DSH 和必要原生依赖，识别模型仍需显式下载。

验收最终包时，将 `LOBUDDY_SOAK_PACKAGE` 设置为该 `.app` 的绝对路径再运行 `npm run test:soak`；脚本会搬迁安装包、使用隔离资料并记录包清单哈希。`LOBUDDY_SOAK_REPORT` 可指定新的报告路径，短测不会标记为两小时通过。`node desktop/tests/package-migration-smoke.cjs` 检查最终包自动导入合成旧库、重启幂等和备份恢复；重复运行用 `LOBUDDY_MIGRATION_REPORT` 指定新文件，保留先前证据。

## 数据升级与回退

从 `v0.6.1-full-agent` 升级到 P2 无需变更 SQLite 版本。停靠方式和听歌律动复用桌宠偏好，纪念物按需计算。`delegation` 及其附属表原样保留。已托付的任务、定时提醒和事件触发均停止执行，历史结果不再进入活动任务或通知队列。原对话和已有日报仍可查阅。手动发起的后台工作流、专注计时、兴趣抓取和主动关怀仍可用。请勿用旧版对正在使用的资料库恢复历史调度。

首次启动会将旧应用资料备份后导入独立 TS 目录，保留实体 ID、来源和版本证据。旧进程必须先退出，损坏库或未知版本会阻止升级。

当前 TS 存储版本为 **11**。打开通过校验的 v3 至 v10 库时，应用会先在数据库旁创建一份 `pre-v11-*.sqlite` 快照，再补齐相处记录及其消息关联。不会批量分析旧聊天。旧版无法直接打开升级后的数据库。切回旧版时使用对应版本的完整备份，数据库快照只覆盖 SQLite 内容。

默认新资料在 Electron 用户资料目录的 `typescript/` 下，旧资料和升级备份保留。本工程应用名为 `lobuddy-desktop`，默认 macOS 路径为 `~/Library/Application Support/lobuddy-desktop/typescript/`；开发或测试可显式指定隔离目录。凭据使用 Electron safeStorage 系统保护并读回校验，不可用时报错。第一次迁移保留旧凭据来源，以便回退。

手动工具只写入新的目标目录：

```sh
npm run storage -- backup DATA WORKSPACE BACKUP
npm run storage -- verify BACKUP
npm run storage -- import BACKUP NEW_TS_DIRECTORY
npm run storage -- restore BACKUP NEW_ROLLBACK_DIRECTORY
```

回退采用 Git 历史中的旧程序和升级前备份。先保存新版快照，再恢复旧版本；新版期间新增聊天不会自动反向合并。旧 Python／Qt／nanobot 源码和对照脚本保留在 Git 历史，不属于当前默认工程。

- [完整 TS 重构计划](plan_/10.21/2026-10-21_lobuddy_full_typescript_rebuild_plan.md)
- [T9 切换记录与剩余验收](reports/2026-10-21_t9_typescript_cutover.md)
- [T10 安装包验收进度](reports/2026-10-21_t10_release_candidate.md)
- [行为迁移清单说明](migration/README.md)
- [项目经验索引](docs/experience/README.md)
