# Task rewards and personality

## When different histories produce the same scores

Inspect `rewardCompletion` in `packages/domain/src/growth.ts` before attributing identical scores to failed storage or memory retrieval. Task difficulty recognizes both Chinese and English terms. The separate rules for technical skill, curiosity and creativity match English words. Each rewarded completion adds 0.3 diligence up to 100. This path leaves friendliness unchanged. `packages/service/src/storage/ledger.ts` applies the reward on successful settlement. `packages/service/src/knowledge/service.ts` presents the scores as tone guidance.

## Reproduction and limits

Verified at `72c4687` with fresh defaults, first through the domain function and then through isolated SQLite settlements following `packages/service/src/ledger.test.ts`. Run 180 distinct completed turns per profile, cycling Chinese music, writing and poster requests in one profile and Chinese coding, database and debugging requests in the other. Both reached 100 diligence at completion 167. The other four scores ended at 50. From fresh defaults, `帮我设计一个游戏` left creativity at 50 while `Help me design a game` raised it to 51.

The ten ledger tests passed, including the legacy thresholds and capped traits case. Preserve existing reward and unlock semantics when evaluating personality changes. Test whether a specific remembered event changes a later choice, controlling for starting state, language and task count. These probes establish the scoring behavior only. They did not evaluate model replies, remembered interactions or autonomous social behavior.
