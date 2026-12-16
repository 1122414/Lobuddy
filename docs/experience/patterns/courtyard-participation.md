# Courtyard participation

## Signals and mechanism

A newly joined guest interrupts a conversation, an observer collects someone else's work or a new arrival shifts the selected stamp. Check three different owners. The host coordinates the scene, each participant chooses locally, and only the local memory gateway can save or remove a keepsake. A temporary seat is never a durable identity.

[AI Town](https://stack.convex.dev/ai-town-v2) helped frame independent resident decisions. The existing portrait and local event history are enough for this small finite conversation. [WebRTC data channels](https://developer.mozilla.org/en-US/docs/Web/API/WebRTC_API/Using_data_channels) would require signaling. The Electron binary offered no TLS PSK cipher in the runtime probe. The current experiment uses built-in [Node net](https://nodejs.org/api/net.html) and [crypto](https://nodejs.org/api/crypto.html) for a single-use authenticated connection, with no new dependencies. [Apple local network privacy](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy) and [Electron security](https://www.electronjs.org/docs/latest/tutorial/security) informed the permission disclosure and sender restrictions.

## Diagnosis and handling

| ID / priority | Problem and evidence | Earlier behavior | Change | Expected result | Risk | Status |
| --- | --- | --- | --- | --- | --- | --- |
| Y1 / high | Network input has no authority over desktop actions or local memory | New surface, no prior room contract | Explicit foreground management command, finite schemas, one local interface, five-minute ticket, per-connection proofs and directional authenticated records | No free text, URLs, peer identities, arbitrary RPC, chat context or tool commands | A holder of the code may join before its intended recipient. Restrict sharing. | Loopback verified |
| Y2 / high | In the four-seat fixture the next pair did not include the host. The initial expectation of a host contribution failed. | The fixture assumed host participation | Check the actual pair and each device's own choice before saving. Require the matching offer or counter, answer, work and finish sequence. | Only the contributors keep a result, independent of which participant coordinated the room | An interrupted sequence can yield no souvenir | Verified |
| Y3 / medium | Earlier roster changes always reset the current moment, identified by code inspection | An unrelated arrival or pause could cancel two partners' work | Keep the same active moment and deadline while both participants remain available. Resolve the next step against the latest roster. | A spectator may leave without disrupting work, a participant's pause cancels it | Continuing after a participant leaves would create false credit | Verified |
| Y4 / high | A confirmation flag followed index zero while new stamps were prepended, identified by code inspection | A second click could target a different item | Pin the selected composite key and arm only its specific dates and count | Live arrivals cannot silently redirect a removal | A changed selection needs confirmation again | Verified |

## Verification

| ID | Task or command | Expected before | Expected after | Actual evidence | Status |
| --- | --- | --- | --- | --- | --- |
| Y1 | `desktop/tests/courtyard-link.test.cjs`, `courtyard.test.cjs`, `npm run test:courtyard` | New scope | Wrong proofs, reused/expired tickets, unrelated endpoints, forged members and untrusted senders rejected | Synthetic connections succeeded once. Invalid traffic and direct album writes were blocked. Lock closed the session. | Passed |
| Y2 | `npm run test:courtyard` and participation tests | Observed the incorrect actor expectation | Two independent choices, one alternative at most, matching local receipts | Two Electron profiles made a moon painting. Two additional visitors agreed on a kite while the original pair watched or rested. | Passed |
| Y3 | `independent local residents cooperate` in `desktop/tests/courtyard.test.cjs` | Predicted interruption | Third resident can join, pause and leave during a proposal | Original two finished once and the third saved nothing. | Passed |
| Y4 | `npm run test:courtyard` with four existing decorations and another autonomous completion | Predicted wrong target | Only the pinned stamp is removed | The new stamp survived and the old painting was removed. The other device kept its own copy. | Passed |

The storage test `courtyard keeps a bounded set` covers 11 simulated calendar years, a leap day, duplicate days, clock rollback and all 32 keys in under 5 KB of serialized album data. The application test verifies backup round trips, malformed JSON rejection, both opt-outs and independent forgetting. A separate accelerated hour rotates 12 directed pairs over four loopback sockets and checks expiry. These are synthetic clocks.

No internet matchmaking, remote model conversation or persistent peer identifier is involved. The two physical Mac case, OS network permission prompt, router isolation, multihomed selection and independent review of the experimental protocol are still unverified. Do not generalize the loopback checks to public networking or the two-hour release gates.
