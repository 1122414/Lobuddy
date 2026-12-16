# Task rewards and personality

## Learning without a review form (2026-12-16)

At `5ca5c9a`, an ordinary conversation could finish without changing the way Lobuddy would help on the next turn. The user had to open a review and describe an impact. The acceptance test now sends ordinary messages and checks the next model input without calling `growth.save`. Existing reports remain readable. The form and date editor mentioned in earlier entries are historical.

Observe only completed foreground work in the allowed scope. A verified task needs its own checked receipt. A new draft, alternatives, a failed attempt or a request for brevity can guide how to help. None establishes satisfaction, ability or a change in the user. The latest eligible observation shapes the response. Repeated observations on three of five distinct dates can add a habit. Current instructions take precedence. Deleting evidence recomputes the habit.

Keep the action decision in `packages/domain/src/growth-observation.ts`. If an eligible message lacks a clear subject, an already budgeted relationship analysis may return a literal span from that same message. Never schedule another call to fill the gap. A bare image caption can borrow a visual subject only from the directly preceding eligible exchange within 30 minutes. Store the two references and no image content, OCR or copied private note. See [storage v10](native-upgrade-boundaries.md#storage-v10-and-adjacent-sources-2026-12-16).

The [Voyager implementation](https://github.com/MineDojo/Voyager) uses execution feedback for iteration. The useful part here is checking observable outcomes. The existing local task receipts and memory gateway cover this need without adding a separate agent or model dependency.

### Changed

| ID / priority | Problem and evidence | Prior behavior | Change | Expected behavior | Risks | Status |
|---|---|---|---|---|---|---|
| A1 / P1 | Ordinary work left no guidance in the application fixture | A manual rating was required | Use actions, adjacent context and checked task receipts | Later help adapts silently | Conservative matching can miss indirect references | Fixed |
| A2 / P1 | Synthetic everyday chat, image captions and empty evidence triggered false entries during development | “我做了个梦” counted as a draft. Standalone images shared a topic. Empty receipts passed | Require relevant work cues, narrow image context and check source or copy metadata | Skip unsupported observations | Broader cues would risk learning from unrelated conversation | Fixed for tested cases |
| A3 / P1 | In the first application probe, a new failure retained old draft advice | Earlier habits could conflict with the latest request | Yield to current work and explicit instructions. Retire foreground engine mappings on pause | A retry interrupts a prior style. Later help respects the pause | The new foreground session loses transient engine history | Fixed |
| U1 / P1 | Repeated prompts and an overlapping setup warning were visible in chat | Each reply offered an editor, each message showed a time | Remove grading and automatic growth prompts. Collapse history and duplicate minutes. Move setup to both headers | Chat stays readable. History, setup and forgetting stay accessible | Old note editing is no longer surfaced | Fixed |
| S1 / P1 | A follow-up uses two exchanges and a task may have a separate receipt | The v9 record could link only one pair | Add nullable sources, revocation and import checks | Protect existing notes and remove unsupported guidance | Older binaries cannot open v10 | Fixed |

### Verified

| ID | Task | Expected before | Expected after | Observed evidence | Status |
|---|---|---|---|---|---|
| A1 | `application.test.ts` automatic growth cases including three synthetic years and repeat import | Observed empty history without a review | Guidance appears and follows revocation | Three dates contributed. Forgetting one removed the habit. A mock analysis accepted only the original span at one reserved call | Passed |
| A2 | `knowledge.test.ts` ordinary work and receipts, plus `application.test.ts` visual draft | Observed two unrelated image rows and accepted empty evidence in intermediate code | Zero generic image rows, no unsupported success | Zero unrelated entries, one attached poster follow-up, fabricated receipts rejected | Passed |
| A3 | `application.test.ts` current problem, short answer, detail override and pause | Observed stale draft guidance in intermediate code | Suppress the conflicting guidance and retain independent background sessions | Retry, brief, explicit detail and subsequent default were distinct. Pause changed the foreground engine only | Passed |
| U1 | `npm run test:growth` in development and the relocated preview | Observed the old rating control and overlapping setup warning | No review prompt or setup overlay in either window | Five timestamps for ten messages. Setup opened from both windows. Checked work created a record without a dialog. Forgetting retained the conversation | Passed |
| S1 | `storage.test.ts` v9, `application.test.ts` forged and revoked sources, packaged legacy migration | Predicted stale derived records without the extra links | One snapshot, preserved note and no orphan guidance | Original v9 note and fingerprints retained. Both anchor messages independently revoked guidance. Packaged v2 restore passed | Passed |

The root `npm run check` run passed 449 tests. A separate one-off lookup probe populated 36,520 synthetic records at ten per day, split among 252 topics. For 25 local calls to `GrowthService.context` per query, the matching median was 3.58 ms and the unrelated median was 1.61 ms. These are single-machine lookup timings. They do not measure model latency, long-term human benefit or adherence by a live provider.

## Earlier experience with the same recent outcome (2026-12-16)

Hold the topic, question and last two outcomes constant. At `f1576f1`, replacing three earlier years of useful counterpoints with three years of useful hints produced byte-identical growth guidance. To distinguish the amount of help from the manner of helping, the latest outcomes still control the amount. Within the same project and topic, three matching positive outcomes among the latest five reviewed dates can inform the manner. Use the last review per date. These thresholds are product choices open to evaluation.

Derive the habit on demand from the source versions. Never copy the user's notes or evidence dates into the prompt. In `packages/service/src/application.test.ts`, `growth keeps a distinct way of helping` now retains the self-check decision in both histories and changes the method. Verified across backup, repeat import, restart, and revocation of a contributing 2021 review during a live turn. The 50-same-day control and later changes are in `packages/service/src/knowledge.test.ts`. `desktop/tests/growth-smoke.cjs` verifies that a date opens the original review and forgetting it removes only the unsupported habit. These fixtures test rules and model input. They cannot establish years of actual benefit or model adherence.

Design reference: the [Generative Agents paper](https://arxiv.org/abs/2304.03442) separates stored experiences from reflections used for future behavior. Here the reflection is a bounded local calculation over explicitly reported outcomes. No extra model invocation or external memory service is required.

## Changing a response to a shared experience (2026-12-16)

Test the same future request with the same last outcome. In `packages/service/src/application.test.ts`, two reports of independent success on one topic yield a self-check suggestion. Correcting the earlier report to success with a hint changes the next suggestion to a single clue. No change to the reward calculation is involved. `packages/domain/src/growth-review.ts` owns this rule. The timeline in `packages/service/src/knowledge/growth.ts` recomputes each transition from the original turn chronology, so backfilling a report must not make it current.

An initial experiment reused the global memory cancellation path. Saving feedback on poster design cancelled an unrelated running dinner question. Keep the IDs and revisions that actually supplied the active suggestion until settlement. Check `growth edits stop only in-flight turns` for both a stale edit and an active revocation. The earlier version produced one cancellation on an unrelated first save. The corrected version produced zero.

Verified in the isolated application fixture, including three synthetic years, backup, repeat import and restart. A separate local probe inserted 5,000 dated records via the gateway and recovered the earliest topic in both the context and the last timeline page. `desktop/tests/growth-smoke.cjs` checks the controls against prepared turns. These checks establish local decisions and model input. Whether model behavior and users' abilities change over time remains unmeasured.

## When different histories produce the same scores

Inspect `rewardCompletion` in `packages/domain/src/growth.ts` before attributing identical scores to failed storage or memory retrieval. Task difficulty recognizes both Chinese and English terms. The separate rules for technical skill, curiosity and creativity match English words. Each rewarded completion adds 0.3 diligence up to 100. This path leaves friendliness unchanged. `packages/service/src/storage/ledger.ts` applies the reward on successful settlement. `packages/service/src/knowledge/service.ts` presents the scores as tone guidance.

## Reproduction and limits

Verified at `72c4687` with fresh defaults, first through the domain function and then through isolated SQLite settlements following `packages/service/src/ledger.test.ts`. Run 180 distinct completed turns per profile, cycling Chinese music, writing and poster requests in one profile and Chinese coding, database and debugging requests in the other. Both reached 100 diligence at completion 167. The other four scores ended at 50. From fresh defaults, `帮我设计一个游戏` left creativity at 50 while `Help me design a game` raised it to 51.

The ten ledger tests passed, including the legacy thresholds and capped traits case. Preserve existing reward and unlock semantics when evaluating personality changes. Test whether a specific remembered event changes a later choice, controlling for starting state, language and task count. These probes establish the scoring behavior only. They did not evaluate model replies, remembered interactions or autonomous social behavior.
## Cross-day handoffs (2026-12-16)

When an unnamed follow-up disappears across sessions, a preference for a topic does not identify which specific work remains. Track explicit progress on a completed turn and identify a single open topic within the project. Compare days, not repeated attempts on the same day. Resolve same-second ties by insertion order. The idle index in `packages/service/src/knowledge/continuity.ts` keeps only bounded metadata and revocable guidance. Recheck sources before adding a reason, choice and next step to the prompt. A short completion requires a consecutive reply and a still-current source. v11 links both so forgetting either can remove the derived completion. Check v10 upgrades and imports separately.

| ID / priority | Problem and evidence | Before | Solution | Expected | Risks | Status |
| --- | --- | --- | --- | --- | --- | --- |
| L1 / high | A request to continue yesterday lost a concrete step in the original application fixture. | Observed on c819111, missing details. | Save source-linked milestones, reflect over day boundaries, re-read only on explicit resumption. | Specific progress survives a restart. | Loss of context vs resurfacing stale or private work. | Verified with synthetic histories. |
| L2 / high | A short completion can refer to a superseded choice. | Predicted with an unguarded handoff. | Validate the origin, project and intervening updates. | A second session cannot close a revised plan by accident. | Wrong work closed vs missing an ambiguous acknowledgement. | Verified in isolation. |

| ID | Check | Expected before | Expected after | Observed / execution |
| --- | --- | --- | --- | --- |
| L1 | `application.test.ts` cross-day restart, dual topics, revised choices, privacy, reflection and expiry. | Observed missing step. | One clear continuation or silence. | Passed, including backup, reimport and forgetting. |
| L1 | `desktop/tests/continuity-live.cjs --live-pair`, fresh vs five synthetic dates spanning 90 days, twice. | Predicted clarification with no history. | Continue on the chosen warm background and title spacing. | Both fresh responses asked where to pick up. Both familiar responses mentioned both details. The first added speculative glyph examples. After tightening the prompt the second offered a tentative spacing value. Four DSH analysis calls, no tools, independent of the user's messages. |
| L2 | `cross-day continuity respects revised decisions` and `v10 work observations`. | Predicted wrong closure or orphan. | Newest choice wins, invalid foreign origin rejected and old records preserved. | Passed. |

A synthetic interval does not measure three months of lived rapport. No claim about model reliability, physical screen observation or user improvement follows from these pairs. The labels describe only explicit work signals, especially short Chinese clauses. Long, sensitive or ambiguous text may be omitted. A live pair costs two provider requests and requires separate approval.

## Personality from distinct dates (2026-12-16)

A total pet score cannot say what a companion would like to do. `packages/domain/src/character.ts` separates manner from interest. It takes the last qualifying observation per active date, caps the window at 16 dates across 1,096 days and requires three dates and two topics. Close votes stay undecided. Use a scoped, transient query for the main window. Keep original topics, private notes and user history out of the portrait and the prompt that expresses it. Recompute from visible sources on demand. A change to the project selected in an empty conversation also has to refresh its desk.

The `companion character` application test verified that a long burst on one topic did not count, removal of the only other topic withdrew the interest, a single new topic did not overwrite it, and weeks of writing alternatives changed both preferences. Restart, backup, opt-out and project isolation passed. One additional live DSH pair using `--choice --live-pair` asked both profiles what they wanted to try. The empty one suggested reading and a walk. After synthetic design sessions spread over 90 days, the other proposed sketching a windowsill plant. This illustrates one conditioned choice, without establishing a general ability to form novel values.

`desktop/tests/growth-smoke.cjs` exercises the native app and built-in assets at 1200×800, 900×620 and 390×490. Check title, focusable controls, reduced copy, no overlapping desk, icon descriptions, dark theme persistence, opening records, withdrawing a source, and the corresponding desk reverting. The default ink and paper palette uses one accent with a single tappable illustration. The priority of user content over controls follows [Linear’s UI redesign](https://linear.app/now/how-we-redesigned-the-linear-ui) and the compact controls in [Things](https://culturedcode.com/things/). The local evidence and reflection split draws on [Generative Agents](https://arxiv.org/abs/2304.03442), using bounded local summaries and explicit withdrawal in this application.

The native check initially waited for a surviving row which was already visible before the forget operation. One run read the old portrait. Wait for the removed source to detach, the surviving entry to render, and the service projection to return null before checking the desk. Two consecutive isolated runs passed with the updated check.

### Long dated history (2026-12-16)

A one-off offline probe loaded the packaged `GrowthService` with an isolated store and injected enabled settings. It inserted 10 synthetic exchanges for each of 3,652 prior local dates using `ChatRepository` and `MemoryWriteGateway.saveGrowth`. The first entry was a pending poster, the others rotated among 251 cover topics. A named continuation recovered the spacing step and marked the age uncertain. Ambiguous requests and opt-out returned no guidance. Forgetting the first source invalidated an outstanding decision and a reopened database did not recall it.

Sixteen more entries across two writing topics, one at a later hour on each of the last 16 dates, shifted both preference and manner from drawing and craft to writing and exploration. The change survived restart. Removing those entries restored the earlier pattern. See the [local measurements](../../../reports/2026-12-16_life-verification.json) for 30 lookups per query. This verifies retrieval and evidence changes once, without modeling extraction accuracy, provider latency or real years together.
