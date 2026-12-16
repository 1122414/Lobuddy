# Lobuddy

浊蒂桌宠陪伴的桌面个人助手，使用 **Electron + React + TypeScript + SQLite + DSH**。支持文字与图片对话、受控工具、关系记忆、主动气泡、持续委托、Jev 判断、技能学习、可验证的工作流改进与本地连续语音。

当前为 macOS Apple Silicon（macOS 14+）发布候选。默认开发、检查、打包和运行不调用 Python。真人十轮、耳机与扬声器回声、完整语音长稳和最终发布验收仍单独记录，不能把自动检查通过视为全部体验验收通过。

## 一起成长

在主窗口任选一条已经完成的回复，点击时间旁的 **一起成长**。从原问题里挑一个 2 到 32 字的话题，选出这次真实的结果，也可以给自己留一句笔记。保存后能看到 Lobuddy 下次准备怎样配合你。

例如，聊「海报排版」时第一次还卡着，下次就先拆开最难的一步。如果一点提示就够了，下次先给线索。连续两次复盘都选「我自己解决了」，下次就给你留出尝试的空间，再帮你自检。也可以告诉它，直接交付、安静倾听或一个不同的观点更有用。说「这次直接给完整方案」可以临时改变方式。

**我的变化** 会解释 Lobuddy 慢慢养成了什么习惯。比如你已经能独立完成海报，过去又多次说不同观点有帮助，它会试着用一个反例陪你自检。展开「我从哪几次经历里学到的？」，在记录列表中点击日期即可查看或纠正那次复盘。

- 第一版采用一条可以核对的规则。对同一话题，最多取最近五个有复盘的日期，每天取原对话时间最晚的一条。至少三天出现同一种正向反馈才形成习惯。没有复盘的日子不计入，也不要求连续签到。新反馈、纠正和遗忘都会重新计算。
- 习惯只影响怎样帮忙。最新反馈为「我还有点卡住」时先停用旧习惯，「听我说就好」时只保留倾听方式。这些记录不会给用户的能力打分，也不会自行修改模型或获得更多权限。
- 在 **记忆与画像 → 关于我 → 一起成长的记录** 回看、纠正或遗忘。记录按原对话时间排列。修改旧经历会重新计算后续建议。遗忘复盘保留原聊天，删除来源对话会一并移除相关复盘。
- 话题按连续词组匹配，忽略大小写和全半角差异。普通对话之间可以沿用，同一项目里的对话可以沿用。不同项目相互隔离。多个无关话题同时命中时，跳过本次建议。
- 默认只使用你确认的反馈。私密笔记保存在本机资料库和对应备份里。模型只收到选中的配合建议，正常聊天内容仍按你的模型配置处理。暂停学习或相处记忆后，可以回看和遗忘记录，暂停期间不新增复盘，也不带入建议。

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
| `packages/contracts/` | 110 个 RPC 方法、事件、配置与持久化数据的 Zod 校验和 TS 类型 |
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

`npm run test:growth` 使用编译后的桌面应用、临时资料库、合成对话和模拟钥匙串，检查复盘、回看、纠正和遗忘。先运行 `npm run check` 构建应用。测试打包版时可以设置 `LOBUDDY_PACKAGE` 指向应用的绝对路径。

```sh
npm run check
npm run check:retirement
npm run test:growth
npm run test:integration
npm run test:desktop
npm run package:mac
npm run verify:package
npm run test:soak
npm run test:voice-soak
```

`check` 不使用模型凭据；原生桌面真实模型检查需要本机配置。长稳默认分别计满 7200 秒，隐藏窗口会按设计结束语音；中断不能按累计时长判通过。打包生成未公开签名/公证的本地 arm64 `.app`，路径写在 `desktop/release/latest.txt`。包包含 Electron、DSH 和必要原生依赖，识别模型仍需显式下载。

验收最终包时，将 `LOBUDDY_SOAK_PACKAGE` 设置为该 `.app` 的绝对路径再运行 `npm run test:soak`；脚本会搬迁安装包、使用隔离资料并记录包清单哈希。`LOBUDDY_SOAK_REPORT` 可指定新的报告路径，短测不会标记为两小时通过。`node desktop/tests/package-migration-smoke.cjs` 检查最终包自动导入合成旧库、重启幂等和备份恢复；重复运行用 `LOBUDDY_MIGRATION_REPORT` 指定新文件，保留先前证据。

## 数据升级与回退

首次启动会将旧应用资料备份后导入独立 TS 目录，保留实体 ID、来源和版本证据。旧进程必须先退出，损坏库或未知版本会阻止升级。

当前 TS 存储版本为 **9**。打开通过校验的 v3 至 v8 库时，应用会先在数据库旁创建一份 `pre-v9-*.sqlite` 快照，再新增共同成长记录表。旧版无法直接打开升级后的数据库。切回旧版时使用对应版本的完整备份，数据库快照只覆盖 SQLite 内容。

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
