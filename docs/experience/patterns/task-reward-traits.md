# Task rewards and personality

## Changing a response to a shared experience (2026-12-16)

Test the same future request with the same last outcome. In `packages/service/src/application.test.ts`, two reports of independent success on one topic yield a self-check suggestion. Correcting the earlier report to success with a hint changes the next suggestion to a single clue. No change to the reward calculation is involved. `packages/domain/src/growth-review.ts` owns this rule. The timeline in `packages/service/src/knowledge/growth.ts` recomputes each transition from the original turn chronology, so backfilling a report must not make it current.

An initial experiment reused the global memory cancellation path. Saving feedback on poster design cancelled an unrelated running dinner question. Keep the IDs and revisions that actually supplied the active suggestion until settlement. Check `growth edits stop only in-flight turns` for both a stale edit and an active revocation. The earlier version produced one cancellation on an unrelated first save. The corrected version produced zero.

Verified in the isolated application fixture, including three synthetic years, backup, repeat import and restart. A separate local probe inserted 5,000 dated records via the gateway and recovered the earliest topic in both the context and the last timeline page. `desktop/tests/growth-smoke.cjs` checks the controls against prepared turns. These checks establish local decisions and model input. Whether model behavior and users' abilities change over time remains unmeasured.

## When different histories produce the same scores

Inspect `rewardCompletion` in `packages/domain/src/growth.ts` before attributing identical scores to failed storage or memory retrieval. Task difficulty recognizes both Chinese and English terms. The separate rules for technical skill, curiosity and creativity match English words. Each rewarded completion adds 0.3 diligence up to 100. This path leaves friendliness unchanged. `packages/service/src/storage/ledger.ts` applies the reward on successful settlement. `packages/service/src/knowledge/service.ts` presents the scores as tone guidance.

## Reproduction and limits

Verified at `72c4687` with fresh defaults, first through the domain function and then through isolated SQLite settlements following `packages/service/src/ledger.test.ts`. Run 180 distinct completed turns per profile, cycling Chinese music, writing and poster requests in one profile and Chinese coding, database and debugging requests in the other. Both reached 100 diligence at completion 167. The other four scores ended at 50. From fresh defaults, `帮我设计一个游戏` left creativity at 50 while `Help me design a game` raised it to 51.

The ten ledger tests passed, including the legacy thresholds and capped traits case. Preserve existing reward and unlock semantics when evaluating personality changes. Test whether a specific remembered event changes a later choice, controlling for starting state, language and task count. These probes establish the scoring behavior only. They did not evaluate model replies, remembered interactions or autonomous social behavior.
