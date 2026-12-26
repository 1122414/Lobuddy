# Courtyard participation

## Desktop Visit sessions, 2026-12-26

The 2D room and its test command below are historical. P3 reuses the authenticated transport. Current entry points are `desktop/electron/desktop-visit.ts`, `shared/desktop-visit.ts` and `npm run test:visit`.

- A working WebSocket pair left the surviving seat visible on disconnect. With [ws duplex streams](https://github.com/websockets/ws/blob/master/doc/ws.md), remote closure can deliver readable EOF while the writable side remains open. `courtyard-link.ts` closes the duplex on EOF and invalidates membership on close. Treat a spent invitation as final. Test both a lost relay and a new invitation after loss.
- A six-digit room is a routing hint. Only the native owner receives the random single-use capability. Use separate protocol labels on the shared authenticated channel. Validate every decrypted frame with the direction-specific strict schema. An authenticated client that sent a window title was disconnected. Both peers must trust the host for guest-to-guest routing. Connection metadata remains observable to the relay.
- Independent senders need independent cooldowns. A single last-event slot erased the earlier bubble during simultaneous replies. Limit delivery per sender, keep a separate six-second timer per note, and bind the draft to the selected seat. Recheck the entire draft for sensitive content before taking the first 15 code points.
- Store a local date and nickname through `MemoryWriteGateway.visit` only after opt-in and both learning checks. Transient RPC avoids a second copy in the request ledger. `packages/service/src/application.test.ts` checks forgetting, restart, malformed backup rows and exclusion from model context.

Verified repeatedly with loopback TCP and local WebSocket clients, and once with the actual Worker bundle in local workerd. `desktop/tests/desktop-visit.test.cjs` exercises revocation, strict frames, endpoint validation, stale invitations and timeout. `desktop/tests/visit-smoke.cjs` checks two isolated Electron profiles, extra seats, interruption and encrypted relay traffic. No public deployment or two-machine LAN was used. See [relay operation](../../../relay/README.md).

## Historical 2D signals and mechanism

A newly joined guest interrupts a conversation, an observer collects someone else's work or a new arrival shifts the selected stamp. Check three different owners. The host coordinates the scene, each participant chooses locally, and only the local memory gateway can save or remove a keepsake. A temporary seat is never a durable identity.

[AI Town](https://stack.convex.dev/ai-town-v2) helped frame independent resident decisions. The existing portrait and local event history are enough for this small finite conversation. [WebRTC data channels](https://developer.mozilla.org/en-US/docs/Web/API/WebRTC_API/Using_data_channels) would require signaling. The Electron binary offered no TLS PSK cipher in the runtime probe. The current experiment uses built-in [Node net](https://nodejs.org/api/net.html) and [crypto](https://nodejs.org/api/crypto.html) for a single-use authenticated connection, with no new dependencies. [Apple local network privacy](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy) and [Electron security](https://www.electronjs.org/docs/latest/tutorial/security) informed the permission disclosure and sender restrictions.

## Diagnosis and handling

| ID / priority | Problem and evidence | Earlier behavior | Change | Expected result | Risk | Status |
| --- | --- | --- | --- | --- | --- | --- |
| Y1 / high | Network input has no authority over desktop actions or local memory | New surface, no prior room contract | Explicit foreground management command, finite schemas, one local interface, five-minute ticket, per-connection proofs and directional authenticated records | No free text, URLs, peer identities, arbitrary RPC, chat context or tool commands | A holder of the code may join before its intended recipient. Restrict sharing. | Loopback verified |
| Y2 / high | In the four-seat fixture the next pair did not include the host. The initial expectation of a host contribution failed. | The fixture assumed host participation | Check the actual pair and each device's own choice before saving. Require the matching offer or counter, answer, work and finish sequence. | Only the contributors keep a result, independent of which participant coordinated the room | An interrupted sequence can yield no souvenir | Verified |
| Y3 / medium | Earlier roster changes always reset the current moment, identified by code inspection | An unrelated arrival or pause could cancel two partners' work | Keep the same active moment and deadline while both participants remain available. Resolve the next step against the latest roster. | A spectator may leave without disrupting work, a participant's pause cancels it | Continuing after a participant leaves would create false credit | Verified |
| Y4 / high | A confirmation flag followed index zero while new stamps were prepended, identified by code inspection | A second click could target a different item | Pin the selected composite key and arm only its specific dates and count | Live arrivals cannot silently redirect a removal | A changed selection needs confirmation again | Verified |
| Y5 / medium | The accelerated room checked only per-seat minimums and an even receipt count | Predicted a missing receipt could be masked by a duplicate | Count transitions into finish and compare each seat's ordered receipt list against only its own contributions | A mismatched picture, missing copy or extra copy fails the test | Duplicate emissions while saving the host's copy could overcount a completed moment | Verified |

## Verification

| ID | Task or command | Expected before | Expected after | Actual evidence | Status |
| --- | --- | --- | --- | --- | --- |
| Y1 | `desktop/tests/courtyard-link.test.cjs`, `courtyard.test.cjs`, `npm run test:courtyard` | New scope | Wrong proofs, reused/expired tickets, unrelated endpoints, forged members and untrusted senders rejected | Synthetic connections succeeded once. Invalid traffic and direct album writes were blocked. Lock closed the session. | Passed |
| Y2 | `npm run test:courtyard` and participation tests | Observed the incorrect actor expectation | Two independent choices, one alternative at most, matching local receipts | Two Electron profiles made a moon painting. Two additional visitors agreed on a kite while the original pair watched or rested. | Passed |
| Y3 | `independent local residents cooperate` in `desktop/tests/courtyard.test.cjs` | Predicted interruption | Third resident can join, pause and leave during a proposal | Original two finished once and the third saved nothing. | Passed |
| Y4 | `npm run test:courtyard` with four existing decorations and another autonomous completion | Predicted wrong target | Only the pinned stamp is removed | The new stamp survived and the old painting was removed. The other device kept its own copy. | Passed |
| Y5 | `a simulated hour` in `desktop/tests/courtyard.test.cjs` plus two wall-clock probes | Predicted even totals with wrong ownership could pass | One matching receipt per contributor, none for spectators | Twelve consecutive accelerated rooms passed. Two independent rooms each ran for one wall-clock hour. | Passed |

The storage test `courtyard keeps a bounded set` covers 11 simulated calendar years, a leap day, duplicate days, clock rollback and all 32 keys in under 5 KB of serialized album data. The application test verifies backup round trips, malformed JSON rejection, both opt-outs and independent forgetting. A separate accelerated hour rotates 12 directed pairs over four loopback sockets and checks expiry. These checks use synthetic clocks.

The [timed probes](../../../reports/2026-12-16_life-verification.json) used each package's main-process modules inside Node, four loopback participants and four independent temporary SQLite stores per room. First run, 30 pieces and 14 agreed alternatives, 15 participations per seat. Signed build, 28 pieces and 10 alternatives, 14 participations per seat. Each room ran continuously for its own hour with all 12 ordered pairings. Both closed automatically. Reopening all four signed-build stores reproduced the exact distinct collections (8, 12, 13 and 11 designs). Repeated same-day designs count once in storage, so a collection can be smaller than the number of collaborations.

No internet matchmaking, remote model conversation or persistent peer identifier is involved. The two physical Mac case, OS network permission prompt, router isolation, multihomed selection and independent review of the experimental protocol are still unverified. Do not generalize the loopback checks to public networking or the two-hour release gates.

### Local appearance (2026-12-20)

The local seat can render its own articulated body from local preferences. Other seats retain the courtyard's finite visitor illustrations. `desktop/tests/courtyard-smoke.cjs` verified the local model, no visitor model instance, and the existing four-seat loopback, restart and removal paths. Nothing in this change transfers artwork, names, habits or chat messages to another machine. The network limits above still apply.
