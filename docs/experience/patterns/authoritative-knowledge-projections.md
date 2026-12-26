# Keep authoritative knowledge separate from its projections

## Live task evidence (2026-12-20)

“刚才” is about a short-lived observation. A day of app totals cannot establish it. The journal and live tasks use the same opt-out and engine retirement logic. `TaskObserver` keeps one previous change and a local salted scope token. Opening the chat preserves the last external observation for at most 45 seconds. No title, URL, AX handle or pixels cross the private task port. An approved computer action still has its own separate permission and observation path.

[Freefall’s change gate](https://github.com/walidboulanouar/freefall/blob/v0.3.0/app/Sources/FreefallClient/FrameGate.swift) and [target resolution](https://github.com/walidboulanouar/freefall/blob/v0.3.0/src/freefall/live/resolve.py) informed this design. Here the background worker reads accessibility information with a time budget. It never asks for screenshots. Approved OCR can supplement a missing label. Apps can omit controls, and visible status text alone cannot prove user intent or completed work.

| ID / priority | Problem and evidence | Before | Handling | Expected after | Risks | Status |
| --- | --- | --- | --- | --- | --- | --- |
| D1 / high | A synthetic expired desktop observation reached the daily question matcher in `JournalMemory`. | Observed a full day’s totals for “我刚才在忙什么”. | Resolve current questions separately and bind only freshly admitted labels. | Normal chat, expiry or withdrawal retire the derived context. | Stale claims without the change. A switch to chat lasting over 45 seconds can lose useful detail. | Verified with isolated inputs. |
| D2 / high | A quoted test line on a PR page and “测试失败的例子” looked like terminal results. | Observed both errors in `task-observer.test.cjs`. | Exclude web results, filter ambiguous labels and recheck tab, process and permissions. | A PR can be identified as review without claiming tests ran. | False results otherwise. Omits genuine web CI results. | Verified with synthetic controls. |
| D3 / high | The control driver retains AX handles by index and can enable Chromium accessibility. | Code inspection predicts a passive scan could disturb an approved action if both shared a cache. | Use an independent read-only worker and never retain its action handles. | Consent, foreground and security checks precede projection. | Shared handles could target the wrong control. Some apps expose little to a read-only client. | Verified in source and fixtures. Real app coverage pending. |

| ID | Test and steps | Before | Expected after | Observed | Status |
| --- | --- | --- | --- | --- | --- |
| D1 | `packages/service/src/application.test.ts` test “only relevant and permitted” with expiry, opt-out, restart, invalid payloads and forgetting. | Observed stale daily fallback. | No daily substitution or stale assistant history. | All assertions passed. | Passed |
| D2 | `node --test desktop/tests/task-observer.test.cjs` after build. Simulate a PR, negative examples, overlapping reads, a PID switch, secure fields and approved OCR. | Observed false results in two cases. | Drop uncertain results and late reads. | All five tests passed. | Passed |
| D1, D3 | `node desktop/tests/journal-smoke.cjs --live-task` after build. Open quick chat with synthetic controls and exercise the checkbox. | Predicted no task data in older builds. | Only the relevant labels reach the existing engine. | Six loopback requests including a report. Two live answers, no raw title, zero native actions. | Passed once. No paid inference or third-party AX claims. |

## One daily narrative with untrusted headlines (2026-12-26)

The journal uses local receipt time (`fetched_at`) and the next local midnight in `packages/service/src/butler/watchlist.ts`. Reject future publication, disabled watches, muted sources and dismissed cards. Use the existing preference rank and deduplication. Read without refreshing, marking read or recording a new preference. A connector may use a private watch title or search target for its label. Screen the complete value before truncation, substituting a generic source kind for an unsafe label. Omit unsafe titles. Up to five title/source pairs may accompany the activity summary. The renderer cannot supply them.

The [OWASP guidance on indirect prompt injection](https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html) informed the separation of trusted instructions and untrusted JSON. `butler/daily-narrative.ts` bounds their combined UTF-8 size to 7,000 bytes, preserves the interest list when trimming optional detail, and calls governed analysis without tools. Test the actual provider payload for URLs, raw notes, credentials, watch labels and instructions. Text filtering alone cannot establish safety.

A per-process lock handles concurrent calls but cannot stop another attempt after a crash. Reserve the current local day in the service-owned SQLite settings before outbound analysis. Busy, unconfigured and historical reports use local generation without consuming a new attempt. An uncertain response keeps the reservation. A successful early model report is a snapshot. The scheduler and restart reuse it, while the live view can show later activity. A missing index cannot authorize overwriting old Markdown.

Repeated checks passed in `packages/service/src/daily-narrative.test.ts`, `desktop/tests/daily-journal.test.cjs` and `npm run test:journal`. The native scheduled case observed one report among 41 local requests, verified the safe source and title, restarted, reused the report and exercised opt-out. The scripted answer tests routing and data boundaries only.

## Daily evidence without manual feedback (2026-12-17)

When a report exists but a new chat recalls only settings or explicit preferences, inspect the evidence actually sent to the engine. `activity.review` covers internal sessions and tasks. The desktop separately stores dated application and browser durations. Asking the user to rate an interaction misses days on which they never chatted.

Use the structured daily records as the source for both outputs. `packages/service/src/knowledge/journal-source.ts` checks local dates, source versions and current controls. `packages/domain/src/journal.ts` counts distinct days, subtracts overlapping browser time and separates dated facts from revisable interpretations. A recurring activity requires at least three dates and a strict majority of the relevant recorded days. Re-read the sources before follow-ups. Avoid feeding archived Markdown, page titles, user-entered application labels or the assistant’s earlier replies back into learning. Forgetting sets a date cutoff while retaining the original reports and visible conversation.

[ActivityWatch’s watchers](https://docs.activitywatch.net/en/latest/watchers.html) informed the distinction between foreground usage and idle time. [Generative Agents](https://arxiv.org/abs/2304.03442) informed the separation of observation, retrieval and reflection. These are design references. The local thresholds are heuristics, and usage alone cannot establish completed work, emotions or intent.

| ID / priority | Signal and evidence | Before | Handling and expected outcome | Risks and status |
| --- | --- | --- | --- | --- |
| J1 / high | Daily activity accumulated without any dialogue. | Observed a time-of-day fallback in the isolated baseline. No daily evidence path reached chat. | Recompute a short observation at report time and for relevant questions. Keep the same daily model call count. | A single observation can mislabel a person. Sparse data stays factual. Verified with synthetic dates. |
| J2 / high | A foreground engine can retain old answers after the prompt changes. | Predicted stale reuse with a prompt-only fix. During development a correction left a session digest behind. | Bind the admitted evidence via `MemoryWriteGateway`, exclude derived replies from recall, retire affected associations on changes and clear short follow-ups on correction. | Rotation may lose unrelated in-engine context. Keep the visible transcript. Verified with isolated policy changes, restarts and session deletion. |
| J3 / high | A 32-handle limit surfaced during repeated evidence changes. | Observed a failure at the 30th rotation with other handles open. | `bridge/dsh/src/index.ts` releases the oldest settled handle under pressure and resumes durable sessions when needed. | Disposing a live agent could interrupt work. Only settled handles qualify. Verified with real DSH and the local response fixture. |

| ID | Reproduction | Expected before | Expected after | Observed verification |
| --- | --- | --- | --- | --- |
| J1 | `desktop/tests/daily-journal.test.cjs` and `packages/service/src/application.test.ts`. Sample six days over New Year without chat, regenerate an old report and open a fresh conversation the day after a report. | No change across days, predicted from the prior independent sources. | One automatic report per eligible date, no lookahead. The next chat receives supporting evidence. | Passed. The third date supports a pattern, a later week changes it, and the first chat needs no form. |
| J2 | `packages/service/src/journal.test.ts` and `application.test.ts`. Replace or remove sources, pause during a turn, forget, restart and delete one of two conversations. | Stale bindings, observed during development. | Affected evidence disappears. Separate sessions and archived text survive. | Passed, including malformed dates, symlinks, disabled sources and excluded queries. |
| J3 | `npm run test:journal` with a packaged application and isolated home. Wait for the real timer, restart, alternate 35 evidence scopes and resume a separate conversation. | Handle exhaustion, observed. | Scheduled report sends one request. All rotations complete and prior ordinary history resumes. | Passed in an isolated build. The non-forwarding loopback fixture checks actual model input, not the quality of a live provider’s prose. |

## Profile cards and their source (2026-12-16)

At `b1824d5`, saving onboarding writes both `companion_profile` and generated memory cards. In `packages/service/src/knowledge/onboarding.ts`, `buildFriendPersonaPrompt` reads the profile independently. The generic edit and forget actions in `desktop/src/components/KnowledgePanel.tsx` update the card through `packages/service/src/knowledge/service.ts`. A successful card deletion can therefore leave its content in new turns.

Reproduced at service level and with the isolated engine fixture from `packages/service/src/application.test.ts`. Save distinct synthetic markers for bio, focus and persona note via `profile.onboarding.save`. Edit the generated about card via `memory.save`. Both bio versions reach a new turn. Delete both generated cards via `memory.delete`, verify absence in `memory.list`, restart and send a greeting in a fresh session. The original three markers still reach the engine. Clearing those fields through the profile editor's save operation removes them on restart. A separate explicit nickname correction and forget passed across simulated date changes and restarts.

Verified with isolated service tests. `profileCardChange` in `packages/service/src/knowledge/onboarding.ts` identifies generated cards by stable ID. The gateway now stores source changes in the same SQLite transaction and startup reconciles old divergences. Check `packages/service/src/application.test.ts` for next-turn context, restart, a same-title manual card, an oversized replacement and injected write failures. The generated-card editor routes to the existing form. The fake engine measures input only.

Control for migration, verified once with the same build. Follow `packages/service/src/storage.test.ts` to back up a stopped synthetic profile, verify it, import twice into a fresh directory and reopen the application on the copy. The updated chat nickname and a matching archive fact reached fresh turns. The superseded nickname and a listening preference forgotten before backup stayed absent, including after restart. This covers a current snapshot on one machine. Restoring an older snapshot can restore earlier user choices.

## A successful lookup can still lose its place in the final context (2026-12-16)

In `KnowledgeService.context`, one active preference can appear in `RelationshipService.context`, the explicit preference list and the hot profile. The final 32,000-code-point slice runs after episodic retrieval. Inspect the assembled turn as well as `MemoryRepository.recall` before tuning the query.

Reproduced at `b1824d5` with the isolated application fixture and default settings. Archive one synthetic fact with a distinct answer marker, then admit global preferences with distinct keys and matching user quotes through `RelationshipService.admit`. Query the archive keyword in a new session. Lookup found the fact in all runs. The marker reached the engine with 150 preferences of 116 characters each and with 180 of 40 characters. With 180 of 116 characters the final context reached 32,000 and omitted the marker, including after restart. A separate service probe reproduced the omission. Exact counts depend on other context and text lengths.

Verified with `a growing preference history` in `packages/service/src/knowledge.test.ts`. Reserve the complete recall block before admitting optional sections and count each record ID once. Preserve the existing section order because the small-budget assertion in `companion-foundations.test.ts` measures the recall section separately. The 116-character application probe above reached the engine with the answer marker at 150 and 180 records and again after reopening at 180. This verifies input, not response quality or the rate at which users acquire preferences.

## Signals and mechanism

The transport boundary also matters. `bridge/dsh/src/transport.ts` checks UTF-16 string length. A fixture with many non-BMP characters passed a code-point budget but failed the transport bound. Track both limits when fitting complete records in `packages/service/src/knowledge/service.ts`. Reserve the image OCR suffix appended by `packages/service/src/tasks/coordinator.ts` on image turns. Verified in the growing preference history case in `packages/service/src/knowledge.test.ts`.

A removed memory remains in a Markdown file, or a disabled skill cannot be enabled again. Inspect the empty-result branch and the actual content authority. Returning early for an empty projection preserves stale facts; deleting the sole skill file discards the only recoverable source. SQLite `INSERT OR REPLACE` also deletes/reinserts rows and can cascade away lifecycle evidence.

## Diagnosis and handling

Keep canonical skill content in SQLite and treat workspace files as projections. Backfill only validated managed paths; missing historical content is an explicit recovery problem. Use an upsert that updates the existing row, preserve IDs and events, and test disable → edit → restart → enable. Empty generated memory projections must be cleared, while unrelated handwritten files are preserved. Test the last item, not only deletion from a nonempty list.

For model context, distinguish DSH `systemPrompt.context` (durable user-role snapshots in 0.1.5rc1) from scoped dynamic sections. Current memory uses a variable-backed system section, avoiding old snapshots and unintended template interpolation. Corrections invalidate prior summary injection without deleting historical source records. This does not erase original chat history or retract a model request already sent.

macOS path comparison must allow `/var` and `/private/var` to resolve to the same managed file. Compare resolved paths while separately rejecting symlinks in the derived managed path; do not use this observation to allow paths outside the workspace.

## Evidence and boundaries

Verified once on 2026-10-16, DSH 0.1.5rc1/macOS arm64. `tests/test_knowledge_service.py` covers projection deletion, summary invalidation, lifecycle/event retention, path aliases and escaped paths. `scripts/smoke_dsh_knowledge.py` verifies actual model recall/correction/deletion, active/disabled skill behavior, approval and restart. See `reports/2026-10-16_p4_knowledge.md`. Legacy files already deleted cannot be recovered by this change; historical absolute-path relocation requires a backed-up migration.

## Activation is separate from storage correctness

A migrated setting or class is not evidence that its scheduler runs in the new entrypoint. The 2026-10-16 Fibona comparison found memory/skill maintenance wired in legacy `app/main.py` but not in `app/service.py` or the new application service, even though legacy fields remain visible in settings. The current experience instance had active memory injection and a system identity row, but no user-profile memories; its automatic skill-candidate setting was false. Verify effective settings, composition-root callers, persisted counts and recent execution evidence independently. Do not infer complete automatic learning from passing CRUD/projection tests. The 29 related tests still passed; they establish existing contracts, not missing orchestration. See `reports/2026-10-16_fibona_learning_gap_review.md` for the bounded findings and unimplemented remedies.

## Forgetting must fence derived work and scope, not only delete a projection

E1 introduces source-linked relations. Source deletion/correction can race an already-issued summary call, and a shared profile projection can leak a session-scoped preference into other sessions. Keep source barriers and an epoch checked after auxiliary model completion; filter scoped relation records in hot context, cold retrieval and shared projections. Retain provenance through the gateway rather than labelling all automatic writes manual. `tests/test_relationship.py` verifies scope, source admission, correction/restart and late-output fencing; `scripts/smoke_relationship.py` twice verified real DSH extraction → correction → new-session recall → forgetting in synthetic databases on 2026-10-16. This is not deletion of historical DSH execution files, provider-held inputs or backups. The UI's source-chat deletion explicitly targets Lobuddy chat rows.


E5 cross-stage validation: new learning consumers must reuse the source barrier, not merely the relationship extractor. `tests/test_evolution_integration.py` verifies that forgetting a correction also stops skill/workflow source jobs, rejects re-extraction, clears candidate revisions and removes the exact originating text from disabled derived skill versions and archives. New model proposals check the relationship epoch after awaiting a response. This covers derivations with recorded source IDs; independently edited text without provenance cannot be automatically identified as a derivation.

A second E5 boundary is recoverable legacy content: when the current skill body exists only on disk, snapshot that actual version inside `get_content` before the first edit increments the version. `TestEvolutionIntegration.test_legacy_current_skill_body_is_snapshotted_before_first_edit` verifies v7 is recovered and v8 is the edit, without inventing v1–v6. Cleanup reads blocked source text solely to erase derived copies; normal retrieval continues to exclude it.

## Retrieval admission is separate from correct storage (2026-10-28)

Signals: a memory exists and a keyword query finds it, but a short conversational question does not include it in the generated context. Inspect budget admission and query construction separately before changing storage, projections or model providers.

At the scan baseline, TS `KnowledgeService.context()` computed remaining episodic space from the current user input length times `memory_prompt_budget_percent`, then subtracted fixed profile/summary space. At the default 0.2, short input could have no remaining space. Its repository call also passed the full input into the default substring LIKE search, so a natural question need not match even when a shorter keyword did. These were separate admission restrictions; broadening retrieval alone did not fix a zero budget.

Verified once with an isolated current-build probe at `6168928`: default runtime settings, bootstrap, and a synthetic episodic memory saved through the gateway. Query `星桥` found one row; `星桥项目上次决定了什么` found zero; neither context contained the target fact. Supporting paths: `packages/service/src/knowledge/service.ts`, `packages/service/src/storage/memory.ts`; full inputs and results are in `reports/2026-10-28_product_state_and_evolution.md` (LS-02). This establishes the context-builder limitation, not universal model recall failure: relation context, project context, engine history and explicit history search are different paths.

The scan did not apply a repair. A1 subsequently reserves a bounded episodic share from `memory_prompt_budget_chars * memory_prompt_budget_percent`, including its heading and separators, independently of utterance/profile size. Zero still disables episodic injection. `MemoryRepository.recall()` uses bounded lexical terms and filters scope, expiry and source barriers before limiting ranked candidates; oversized candidates do not block later fitting ones. Settings metadata documents the corrected budget basis.

ICU segmentation is not automatically a query strategy: the actual runtime split 星桥 into single characters, and naive grouping joined a trailing 的 to the name. Group adjacent non-function single Han characters while separating stop words. This is a lexical heuristic, not semantic retrieval; vague follow-ups need the explicit conversation handoff rather than arbitrary old facts.

Verified once by the eight `companion-foundations.test.ts` cases plus current root checks (262 tests) on 2026-10-28. The original short queries now include the synthetic fact; privacy/expiry/barrier filters, corrected/deleted sources and tiny/zero budgets are checked. See `reports/2026-10-28_a1_companion_foundations.md`. This does not establish universal recall quality or real-model continuity; A2 and subsequent quality evaluations remain necessary.
