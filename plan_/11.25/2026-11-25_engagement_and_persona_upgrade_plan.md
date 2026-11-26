# Lobuddy 日常互动率、真人朋友气质与冷启动体验升级计划（2026-11-25）

> 关联主计划：[2026-11-20 桌宠管家升级计划](../11.20/2026-11-20_desktop_butler_upgrade_plan.md) · [五项目对比与核心机制](../11.20/2026-11-20_companion_research_and_mechanisms.md)
> 状态：**核心产品方向与交互决策已与用户对齐，沉淀为实施计划，准备按阶段 A → B → C 落地**

---

## 1. 核心痛点诊断：为什么“开着它”却不想去交互？

结合 2026-11-25 实机体验截图与源码走查，导致日常打开意愿低的核心原因集中在四个维度：

1. **视觉与交互的“工单控制台感”破坏陪伴沉浸**
   - `desktop/src/components/Conversation.tsx` 与 `Sidebar.tsx` 硬编码了 `L` 方块头像与 `Lobuddy` 名称，未跟随用户已命名的伙伴名称，也未联动桌宠形象。
   - 普通闲聊轮次直接复用 `TaskRow`（`desktop/src/components/TaskList.tsx`），发送“你能做什么”会直接弹出带流程图标的 `[排队中] [取消]` 任务卡，回复结束后还会残留一条 `执行结束` 灰条。
   - 聊天区顶部常驻 `本次关联项目 [不关联项目 v]` 表单控件，`QuickChat` 底部在无任务时仍常驻“暂时没有后台任务”。
2. **底层人设偏“客服 AI 助手”，不像真人朋友**
   - `packages/service/src/knowledge/service.ts` 中默认注入 `I am an AI desktop pet assistant`，缺少微信式短句口语与“偏真人朋友”的对话节奏基线。
   - `settings.pet_name` 与 `pet.name` 存在多源展示不一致的风险。
3. **冷启动死锁（无初始画像 → 无聊资 → 永远沉默）**
   - 首次使用时记忆库、近况与 Watchlist 均为空；主动邀聊严格依赖已有素材，导致桌宠长期安静无反应，用户也想不起来点它。
4. **三个高频日常钩子各断了半截**
   - **被动投喂**：`Watchlist` 关注速报目前仅停留在「管家简报」页和 QuickChat 简报 Tab，尚未接通到桌宠主动冒泡，也未打通“点微卡 → 带上下文进 QuickChat 接话”。
   - **瞬态伴侣**：桌宠目前仅支持单击开 QuickChat 与拖拽，缺少毫秒级本地微交互（双击轻戳、拖拽晃动、深夜/专注结束短反应）。
   - **随手丢事**：缺少“呼出 QuickChat → 扔一句话/链接 → `Esc` 立刻关闭”的零阻力氛围。

---

## 2. 已确认的产品与交互决策

| 决策项 | 确认结论 |
|---|---|
| **高频互动钩子** | **(1) 被动投喂顺手接话 + (2) 1 秒瞬态伴侣 + (3) 随手丢事副驾驶** 三者组合 |
| **伙伴气质定位** | **偏真人朋友**；内置三档朋友底色预设：**松弛损友** / **日常搭子** / **冷静老友** |
| **头像方案** | **B 方案 + 兜底**：优先显示单独上传的聊天高清头像（可选） → 默认自动截取当前桌宠形象 → 无图时兜底显示**用户已命名伙伴名称的首字**（彻底移除所有硬编码 `L`） |
| **初始画像方式** | **先方式 A（3 步轻量卡片引导，30 秒搞定、可随时编辑）→ 后续衔接方式 B（日常自然聊天渐进补全）** |
| **桌宠手势分工** | **单击**：保持直接打开 QuickChat；**双击**：触发毫秒级本地瞬态轻戳反应（不走大模型、不进聊天历史） |
| **实施范围** | 阶段 A + 阶段 B + 阶段 C 完整落地，按小步提交与全量门控验证推进 |

---

## 3. 五大模块详细设计

### 模块 1：形象与身份全局统一（干掉 `L` + 头像 B 方案 + 命名同步）

- **契约与存储扩展（向后兼容）**：
  - `packages/contracts/src/models.ts`：`CompanionPreferencesSchema` 新增可选字段 `avatar_image_id: z.string().max(128).optional()`。
  - `packages/service/src/companion/appearance.ts`：新增 `importAvatar(path: string)` 与 `clearAvatar()`，复用 `ImageStore`、`readPrivate`（5MB 限制）与 `sharp` 全帧安全解码校验；资产继续通过沙箱协议 `lobuddy://pet-asset/<image_id>` 加载。
  - `desktop/electron/main.ts` & `preload.ts`：新增 `pet:pickAvatar` / `pickAvatar()` 仅打开本地图片选择器并转交服务校验，不向渲染层暴露文件系统路径。
- **统一头像组件 `CompanionAvatar`**：
  - 新建 `desktop/src/components/CompanionAvatar.tsx`，全局替换 `Conversation.tsx`、`Sidebar.tsx`、`QuickChat` 中的硬编码 `L`：
    1. 若配置了 `avatar_image_id` → 展示圆形裁剪高清头像；
    2. 否则 → 展示当前桌宠形象特写（内置 8×11 精灵图取安静状态第 0 帧头部区域；自定义 8×11 精灵图取第 0 帧；自定义单图/动图用 `object-cover object-top`）；
    3. 图片加载失败或无图 → 展示伙伴名首字（`Array.from(petName)[0]`，如“小”）。
  - 外观设置页（`CompanionPanel.tsx`）新增「聊天头像」配置区：预览当前圆形头像、上传自定义头像、恢复跟随桌宠。
- **伙伴名字全局统一**：
  - `Sidebar.tsx` 左上角、`QuickChat` 标题、`Conversation.tsx` 空状态文案、`KnowledgeService.bootstrap()` 与系统提示词统一以 `pet.name` 为权威展示名（重命名后同步 `settings.pet_name` 并通过 `config.changed` 通知全窗口刷新）。

### 模块 2：聊天去“工单化”（微信式随手聊质感）

- **移除普通聊天的 `TaskRow` 排队卡与完成灰条**：
  - `Conversation.tsx`：
    - 正在进行中的普通对话轮次不再渲染 `TaskRow`（告别 `[排队中] [取消]` 卡片），改为伙伴头像旁的轻量呼吸指示器（三点微动 + `正在想…` / `正在输入…`），悬停时在气泡右上/右下角淡入轻量「停止」按钮；
    - 已经有流式/部分 `output_text` 时直接呈现自然气泡，不叠加任务边框；
    - 仅当出现错误（`task.error`）或被取消时显示极简状态提示；撤掉聊天底部的 `.completed-task`（`执行结束` 灰条），完整任务执行与验收细节继续留在「管家简报 → 任务」页。
- **释放顶部与底部空间**：
  - 将 `ProjectSelector`（`本次关联项目 [不关联项目 v]`）从聊天区顶部移至 `Composer` 左下角紧凑胶囊按钮（未关联时低调呈现为轻量图标/“关联项目”，已关联时显示紧凑项目徽章，点击弹开或切换选择）。
  - `QuickChat` 中 `background.length === 0` 时隐藏“暂时没有后台任务”状态条，有后台任务运行时再柔和浮现。

### 模块 3：「偏真人朋友」表达基线 + 双向初始画像（方式 A 先行，方式 B 衔接）

- **结构化初始画像模型（`CompanionProfileSchema`）**：
  - 存放于 `preferences`（键 `companion_profile`）并经由 `MemoryWriteGateway` 同步投影到 `user_profile` / `system_profile`（保证遗忘/编辑一致性与透明度）：
    - `completed: boolean`（是否已完成首次 3 步引导，支持跳过与随时重开）
    - `persona_preset: 'banter' | 'buddy' | 'calm'`（松弛损友 / 日常搭子 / 冷静老友）
    - `persona_note: string`（可选自定义一句补充人设）
    - `user_focus: string[]`（最近在忙的方向标签，如独立开发、游戏、学习成长、创作等）
    - `user_bio: string`（可选一句话近况）
    - `schedule_rhythm: 'early' | 'regular' | 'night_owl'`（作息习惯）
    - `checkin_rhythm: 'quiet' | 'twice_daily' | 'casual'`（主动碰头节奏）
    - `chat_style: { short_casual: boolean }`（默认 `true`：开启微信式短句口语基线）
- **RPC 接口**：
  - `profile.onboarding.get`：返回当前初始画像、伙伴名、称呼与已有 Watchlist 摘要；
  - `profile.onboarding.save`：原子保存伙伴名（同步 `pet.name` + `settings.pet_name`）、用户称呼、朋友底色、近况与节奏，经 `MemoryWriteGateway` 写入可读可删的 `user_profile` / `system_profile`，按勾选结果批量创建首批 Watchlist 并异步触发一次静默刷新，同时联动调整主动陪伴策略（如免打扰时段/日频次）。
- **前端 3 步轻量卡片引导（`OnboardingWizard.tsx`）**：
  - 首次进入（`!completed` 且未手动跳过）以优雅毛玻璃卡片呈现，30 秒可完成，也支持在「记忆与画像」页随时重新编辑：
    1. **认识一下**：伙伴名字（预填已起的名字）+ 怎么称呼你 + 选择朋友底色（松弛损友 / 日常搭子 / 冷静老友，每档附一句真实口吻试听示例）；
    2. **你的近况与作息**：点选近期关注方向标签 + 作息类型 + 主动打扰节奏；
    3. **勾第一批关注（破冷启动）**：提供数个可直接勾选的常见公开源示例（或自填 RSS/关键词/GitHub/B站创作者），点完成立即拉第一批动态。
  - **后续方式 B 衔接**：未填的槽位保留为空，既有 `relationship` 后台学习在自然聊天中识别到稳定偏好与关注话题后继续平滑补充。
- **底层提示词去 AI 味（`packages/service/src/knowledge/service.ts`）**：
  - 替换 `I am an AI desktop pet assistant` 模板为按 `persona_preset` 生成的自然真人朋友基线；
  - 注入“微信聊天表达规范”：日常闲聊默认 1–3 句自然口语，禁止主动输出 Markdown 标题与 `1. 2. 3.` 条目列表，禁止客服式客套收尾（如“如果你还有什么需要可以告诉我”）；仅在用户明确要求整理、总结、列清单或写方案时使用结构化排版。
- **空白对话页个性化开场**：
  - `Conversation.tsx` 无消息时，用伙伴头像 + 按时段和 `persona_preset` 生成的自然开场白 + 3 个结合当前画像与 Watchlist 的一点击发胶囊（例如“看看我关注的今天有啥新动态”“我这周忙了些啥”“陪我专注 25 分钟”）。

### 模块 4：打通 Watchlist → 桌宠冒泡 → 带上下文进 QuickChat（钩子 ①）

- **速报微卡推送通道**：
  - 在 `packages/service/src/companion/` 与 `WatchlistService` 间建立只读桥接：
    - 当 `Watchlist` 存在未读、未忽略、未被静默冷却且尚未通过桌宠推送过的高优 `BriefingCard` 时，将其作为低侵入候选接入 `Companionship`（受既有硬门控保护：免打扰时段、专注中、语音中、正在输入、每日上限、最小间隔、外部资讯每日独立上限、未回应冷却加倍）。
  - 扩展 `CompanionNoticeSchema`（向后兼容可选字段）：
    - `kind?: 'topic' | 'care' | 'briefing'`
    - `briefing_card_id?: string`
    - `source_label?: string`
    - `url?: string`
- **口吻包装与交互闭环**：
  - 桌宠速报微卡展示来源徽章 + 朋友口吻引导语（按 `persona_preset` 轻包装）+ 标题摘要；
  - 点击微卡 → 调用 `companionship.accept` 并将该条速报的来源与标题作为轻量上下文交接进新/当前会话，立刻打开 QuickChat；用户可直接点「看原文」或顺口问“帮我总结一下重点”；
  - 点击「稍后」或「不再推这类」→ 同步调用 `briefing.feed.feedback`（触发偏好降权与静默冷却）及 `companionship.feedback`。

### 模块 5：桌宠 1 秒瞬态伴侣（钩子 ②，零延迟桌面存在感）

- **手势与触发规则（严格遵守用户确认的第一种手势）**：
  - **单击桌宠**：立刻打开 QuickChat（使用轻量 `220ms` 延迟区分单击与双击，或单击响应迅速且双击无缝接管，确保不误触、不拖慢呼出）；
  - **双击桌宠**：不打开窗口，原地弹出 3.5 秒自动淡出的轻气泡（本地短语池，0ms 响应、不走大模型、不进聊天历史、不耗 token），同时短暂切换桌宠精灵动画态（如 `speaking` / `listening` 1.5s 后回落 `quiet`）；
  - **其他本地轻触发**：
    - 拖拽大幅晃动桌宠松手时，偶尔冒一句被拎起来的吐槽（带冷却，不刷屏）；
    - 一轮专注刚结束时冒一句轻松收工语；
    - 深夜（依作息画像判定，如夜猫子推迟到 `01:30`，常规 `23:30`）首次轻戳时带一句温和夜宵/早点睡提醒。
- **短句池按朋友底色分流（`desktop/src/petReactions.ts`）**：
  - `banter`（松弛损友）/ `buddy`（日常搭子）/ `calm`（冷静老友）各维护一组自然短口语，带最近防重复轮换；
  - **优先级让路**：当存在正式通知、审批提示、错误提示或未消化的 `Companionship` 正式气泡时，双击瞬态气泡不覆盖重要消息。

---

## 4. 分阶段实施顺序与验收标准

每阶段完成后执行定向单测 + 全量 `npm run check`，验证通过后提交独立中文阶段 commit（不推送、不重写历史）。

| 阶段 | 包含范围 | 核心验收项 |
|---|---|---|
| **阶段 A：形象、去工单化与桌宠瞬态伴侣** | 模块 1（头像 B 方案 + `avatar_image_id` + 名字全局统一 + 干掉 `L`）+ 模块 2（去聊天 `TaskRow` 排队卡与完成灰条、收纳 `ProjectSelector`、隐藏空后台条）+ 模块 5（桌宠双击瞬态反应 + 拖拽/专注轻反馈） | 1. 全项目搜索不再出现硬编码聊天 `L` 头像；<br>2. 头像优先级（自定义头像 > 桌宠形象 > 伙伴名首字）与 `sharp` 安全上传测试全绿；<br>3. `npm run check` 全绿。 |
| **阶段 B：双向初始画像 + 真人朋友表达基线** | 模块 3（`CompanionProfileSchema`、`profile.onboarding.*` RPC、`MemoryWriteGateway` 同步、3 步引导卡片、记忆与画像页重编辑入口、去 AI 味提示词、空白对话开场白与一键胶囊） | 1. 初始画像写入/编辑/遗忘屏障一致，不破坏旧数据兼容；<br>2. 提示词与角色底色切换单元测试通过；<br>3. `npm run check` 全绿。 |
| **阶段 C：Watchlist 接通桌宠速报微卡闭环** | 模块 4（`Watchlist` 新高优卡片接入 `Companionship` 频控通道、`CompanionNotice` 扩展、桌宠速报微卡渲染、点击带上下文进 QuickChat、稍后/不再推联动偏好降权） | 1. 门控/免打扰/专注/冷却/偏好降权集成测试通过；<br>2. 外部内容隔离不执行指令；<br>3. `npm run check` 全绿。 |

---

## 5. 架构与安全红线复核

- **零额外依赖**：不引入 Python、新原生模块或外部未固定依赖。
- **渲染层最小权限**：头像上传仅通过主进程 `dialog.showOpenDialog` 获取路径并交由 `packages/service` 的 `CompanionAppearance` 校验后存为 `pet-asset`，渲染层只接触 `image_id`。
- **记忆一致性**：初始画像与后续修改统一经 `MemoryWriteGateway` 落地，支持在「记忆与画像」查看、编辑、遗忘并联动清理派生上下文。
- **外源内容隔离**：Watchlist 推送到桌宠微卡与 QuickChat 上下文的标题/摘要严格标记为不可信外部数据，绝不作为指令执行。
