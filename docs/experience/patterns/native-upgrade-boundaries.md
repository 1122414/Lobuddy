# Preserve recovery boundaries during native upgrades

## Local preview integrity and isolation (2026-12-16)

For a relocated build, check both the files under `Contents/Resources/app` and macOS resource sealing. The pinned Electron bundle, four nested frameworks and four helper apps each carried an ad hoc linker placeholder without entitlements. Resealing only the outer app left the Electron framework invalid. Follow [Apple's inside-out order](https://developer.apple.com/library/archive/technotes/tn2206/_index.html) after generating the manifest. Reserve `--deep` for verification. Ad hoc signing does not establish a developer identity, notarization or [stable local network consent across builds](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy).

| ID / priority | Problem and evidence | Before | Change | Expected | Risks | Status |
| --- | --- | --- | --- | --- | --- | --- |
| V1 / high | The old soak fixture supplied four of six credential fields | Predicted fallback to legacy Keychain for a missing value in `migrateCredentials`. No evidence of a real read | Load the target's `SECRET_FIELDS`, isolate home, data, profile and development app path. Use mock Keychain, switch off unrelated collection and wait for the manager URL | Synthetic runs avoid personal credentials and settings | Unwanted credential access vs no coverage of real Keychain behavior | Verified in both entrypoints |
| V2 / medium | Manifest verification passed while strict macOS validation failed | Observed identifier `Electron`, unbound plist and unsealed resources | In the fresh staging directory only, accept linker placeholders without entitlements. Sign nested bundles first and verify before replacement | Local application identity and sealed contents | Broken seals vs stopping packaging for review when upstream signatures change | Verified on arm64 |
| V3 / medium | Rebuilding in an isolated tree changed four assets | An HTML file left under `desktop/release` affected the [Tailwind scan](https://tailwindcss.com/docs/detecting-classes-in-source-files) | Limit sources to `desktop/src` and `desktop/index.html` | A previous package cannot change the next UI | Unrelated CSS in the build vs needing explicit sources for future external UI packages | Verified twice |

| ID | Check | Before | Expected | Actual | Status |
| --- | --- | --- | --- | --- | --- |
| V1 | `desktop/tests/runtime-soak.cjs` on development and relocated builds | Predicted legacy account fallback, possible selection of the pet window | All accounts supplied, mock switch active, no clipboard or rhythm collection | Both entrypoints verified offline tasks without orphans in short probes. A separate package quit produced `app_quit_observed` | Passed |
| V2 | `npm run verify:package` and `codesign --verify --deep --strict` on a clone, then append to its HTML | Observed strict failure before modification | Both accept the clean build and reject a modified resource | Both rejected the changed clone and passed on the unchanged delivery. Synthetic v2 migration, restart, restoration and both native UI checks passed | Passed |
| V3 | In an isolated build without Git ignores, add `tracking-[73px]` under the release directory, rebuild with and without it | Observed CSS size 144,181 → 144,311 bytes | Identical CSS | 134,738 bytes each, byte-identical. Two consecutive signed packages matched on 1,986 manifest entries and the main executable digest | Passed |

### Installed build and first launch (2026-12-20)

Two local builds reported 0.6.1. Compare the installed `Contents/Resources/app/assets/bundle-manifest.json` with the tested build, run [verify-package.mjs](../../../scripts/ts/verify-package.mjs) on the installed path and verify its signature separately. In one arm64 replacement both checks passed, as did [the isolated model test](../../../desktop/tests/journal-smoke.cjs) with `--pet-model`.

macOS reported the normal instance as launched while its main process was still waiting in a Keychain call. Only the system authorization window was visible. [Startup](../../../desktop/electron/startup.ts) opens the vault before [main](../../../desktop/electron/main.ts) starts the service and windows. The isolated test uses a mock Keychain. Leave the normal instance running for the user to respond locally, then check for its pet window and a service process holding the existing database. A new PID alone cannot establish readiness.

**Recheck live key access after replacing an ad hoc build (2026-12-21).** After installing `a76bd65` over another 0.6.1 bundle, System Settings showed Input Monitoring on and the count increased, yet [the pet panel](../../../desktop/src/components/CompanionPanel.tsx) offered to enable key display. It reflects [CGPreflightListenEventAccess](../../../desktop/electron/typing-tracker.ts). The builds had different designated code hashes. Toggling the old entry off and on and relaunching did not resolve the mismatch. With explicit permission, replacing only that entry with the installed `/Applications/Lobuddy.app` via System Settings and relaunching restored “实时键位已开启”. Verify the running path and service again, especially if several backups exist. The same mismatch recurred on macOS arm64 after the keyboard update and the 2026-12-22 sidebar avatar fix. In all three cases the live panel confirmed access after replacing the entry and relaunching. Leave any local authentication prompt for the user. This does not establish the exact cause or verify a physical keystroke. The isolated model test deliberately disables real typing.

### Timed validation

The [two independent relocated runs](../../../reports/2026-12-16_life-verification.json) each completed 240 verified source-digest tasks in 7,200 uninterrupted seconds with zero orphan processes. Both passed the same `resourceVerdict` threshold of less than 65,536 KiB growth from samples 21–40 to the final 20. Intermediate readings moved above and below this threshold. The final differences were +54.7 MiB on the earlier build and −133.6 MiB on the signed build. These observations do not establish that signing affected memory. A separate 800-second diagnostic recorded 209 DOM nodes and 39 buttons at every ten-task sample from task 30 to 310. Short checks, overlapping runs and time spent preparing a profile never add to the acceptance timer. Voice, physical-device and real-account qualification remain separate.

## Storage v10 and adjacent sources (2026-12-16)

A follow-up like “这样呢？” can depend on both the current exchange and its predecessor. A single pair of message references leaves the learned behavior behind when the earlier exchange is removed. Migration `008-growth-sources` adds nullable links to both preceding messages, with cascade deletion and indexes. Both the read filter and the write gateway honor barriers on all four messages. Backup import checks completion, session, project, adjacency, elapsed time, original subject and the evidence behind checked tasks. A forgotten row keeps its revision and drops its contents and optional links.

In `packages/service/src/storage.test.ts`, `v9 retains private notes` reopens a synthetic v9 store twice, verifies its original migration fingerprints and checks a revision-two note in the live store and the single v9 snapshot. For versions 3 through 9 use a fresh `pre-v10-*.sqlite` snapshot alongside the database. A full rollback still needs the matching application and complete backup. Keep old SQL unchanged and update the expected migration count in fixtures that reconstruct an earlier schema.

Verified on macOS arm64 with synthetic data. In `desktop/tests/package-migration-smoke.cjs` a relocated v10 package preserved the v2 source, session and message on restart, created one backup, and restored v2 from the checked backup. The v9 upgrade was tested in the storage suite. No personal library was opened.

## Storage v9 and isolated package checks (2026-12-16)

The management window can connect before the pet is observable at its final URL. `desktop/electron/windows.ts` navigates each window independently. One native growth check failed at a one-shot pet lookup. Waiting separately for each exact URL and DOM readiness in `desktop/tests/growth-smoke.cjs` passed four consecutive development runs and a relocated preview. Keep the rejected pet request assertion. Main-window readiness alone does not test that boundary.

When adding a migration, also check `ImportMarkerSchema` in `packages/contracts/src/storage.ts` and repeat the import. The initial v9 backup could be created but the second import rejected its v9 marker. Keep earlier migration SQL byte-identical. The v8 upgrade case in `packages/service/src/storage.test.ts` checks the snapshot and prior fingerprints. The import validator checks turn provenance and empty forgotten records in addition to table shape.

Launching a relocated unsigned build with synthetic credentials timed out in the macOS Keychain authorization path. A separate Chromium profile alone did not isolate this operation. For synthetic tests only, use [Electron's mock Keychain test switch](https://releases.electronjs.org/pr/53790) and supply disposable values for all secret fields so legacy account lookup is never needed. Verified in `desktop/tests/package-migration-smoke.cjs` and `desktop/tests/growth-smoke.cjs`. This does not qualify production Keychain access or a real provider.

## Keep the test owner reachable (2026-12-16)

When the first assertion of `SQLite execution ownership` in `packages/service/src/storage.test.ts` intermittently admits a second owner, check whether the child still references its lease. A live timer kept the process running while the unreachable SQLite connection could be collected. On arm64 Node 24.16.0, 2 of 12 ordinary probes and 12 of 12 forced-GC probes acquired a second lease. Retaining the lease in the child's SIGTERM handler prevented all 24 acquisitions. The original SIGKILL, recovery and symlink assertions then passed in 12 consecutive isolated runs. Production `Store` already retains its lease.

## Additive TS storage upgrades and sealed snapshots (2026-10-28 A2)

The v3→v4 handoff migration preserves the original migration SHA and still requires every frozen v3 column. It takes a private SQLite snapshot before a transactional additive migration; failure leaves version 3 and its old records. Legacy v0–2 remains a separate-directory import. A database snapshot is not a complete runtime rollback archive: engine files, workspace and credentials require the existing full backup path.

The new v4 backup/import regression exposed an existing WAL archive boundary: read-only SQLite verification could create `-wal`/`-shm` files, so the second manifest verification rejected its changed inventory. `sealSnapshot` changes only newly created, unpublished snapshots to DELETE journal mode before manifest hashing. It never changes the live writer or an existing archive. Repeated v4 import, v3 migration rollback, damaged-column rejection and preserved migration identity passed in `packages/service/src/storage.test.ts`; the actual Electron v3 opening path passed in `desktop/tests/handoff-smoke.cjs`. Verified once on macOS arm64, with synthetic records. Existing archives were not repaired.

## Reject incompatible schemas before any initialization (2026-10-21)

The old desktop database initializer accepted newer versions before later runtime-ledger checks rejected them. Initialization could therefore precede the compatibility decision. The transitional initializer now checks `DESKTOP_SCHEMA_VERSION` before DDL or task recovery. `TestBackupMigration.test_newer_database_is_rejected_before_any_legacy_initialization` verifies unchanged bytes for a synthetic newer database. This protects the current compatibility source, not previously distributed binaries. Always pair a rollback executable with its own backup.

The TS importer uses a separate directory and version 3 marker. A separate SQLite exclusive transaction owns execution; real process termination releases it without deleting lock files. Imported running work becomes interrupted and authorized delegations require review; engine associations receive recovery markers. Later domain code must enforce those markers before resuming. Frozen records from the Python public service verify IDs, relationship revisions, source barriers, skill/workflow versions and files. See `packages/service/src/storage.test.ts` and `reports/2026-10-21_t3_typescript_storage.md`. Verified once on macOS; real user data and final UI migration remain untested.

## Signals and mechanism

Copying SQLite bytes while WAL is active can omit committed rows. Restoring the business DB without DSH session files leaves engine-session mappings pointing to missing execution records. Removing plaintext credentials before checking the native store can leave a working installation unable to authenticate.

## Handling

Use SQLite online backup, private file permissions and a complete checksummed manifest. Stop the runtime before copying its session files. Import into a fresh sibling directory, validate paths and integrity, then atomically rename the directory into place. Never mutate the original DB during an import. Mark the schema version so the transitional legacy entry refuses upgraded databases. An exact snapshot restore uses the matching old program and restored data; it is not a reverse migration.

Write and read back every credential in the app's own Keychain namespace before removing any legacy binding. Preserve the entire original `.env` and DB credential rows when native storage fails. Parse dotenv bindings rather than deleting lines, because quoted multiline values span lines. Detect concurrent edits before replacing the file. Never pass a secret in process arguments or return it to the renderer.

P8 exposed a second credential boundary: a primary LLM key in the environment must not suppress an optional Fish key in Keychain, and an older stored optional key must not overwrite its explicit replacement. Resolve precedence independently per field. Both directions are covered by `tests/test_voice_service.py`; configuration unit tests mock native storage and use temporary directories. The legacy adapter fixture also required explicit data/log paths: a temporary workspace alone still allowed memory projections to write the checkout's default data directory. After correcting that fixture, full regression passed with the original projection unchanged.

## Supporting observations

The old full-suite compile check used cwd-relative source paths and failed when tests were run in an isolated directory to avoid writing test memory into user data. Resolve code paths from `__file__`; keep mutable fixtures in temporary directories.

Google's unauthenticated HTML search returned a navigation-only page and DuckDuckGo rejected the request in this environment. A successful HTTP response is not proof of useful search results. The bounded Bing RSS path returns structured items and source links; reject missing items and XML entity declarations. Recheck availability instead of treating one provider's success as universal.

## Evidence and limits

Verified once on macOS arm64, 2026-10-16. `tests/test_upgrade_data.py` verifies idempotent imports, corruption rejection, stopped-runtime backup, unchanged source and credential failure preservation. `scripts/smoke_native_capabilities.py` verifies synthetic native Keychain items, opening a disposable document and public web reads. The real legacy DB was backed up/imported/restored with identical pet/session IDs and values. Secrets are not included in experience records. See `reports/2026-10-16_p5_capabilities.md`. Windows credential storage and public distribution signing remain separate acceptance work.

## Default entrypoints and readiness can still target the old runtime

On 2026-10-19, changing pyproject entrypoints did not update the already-installed `.venv/bin/lobuddy`; editable-install metadata must be refreshed too. The old health command invoked legacy bootstrap, so using it against desktop data could initialize the wrong runtime. Keep legacy bootstrap available for its own entry, use a read-only DSH diagnostic for the default command, and share settings decoding rather than silently ignoring database overrides. `tests/test_desktop_health.py` verifies no directory creation, corrupt DB preservation, stored settings, redacted errors and no Qt/nanobot imports; the bundled interpreter check also passed. This checks local readiness, not provider connectivity or real audio devices.

## Test isolation includes every writable path

On 2026-10-21, `tests/test_53_phase1_verification.py::TestSkillFileCleanup::test_archive_skill_removes_original_file` set temporary workspace and skill paths but omitted `skill_archive_dir`. Its fixed-content archive appeared under the checkout's default `data/skills/archive/`. Set that field explicitly and assert the resulting archive is under the temporary directory; do not merely hide the artifact with an ignore rule. The existing artifact was preserved outside tracked paths. The targeted 47-test run and subsequent 1077-test full regression passed in isolated snapshots; this verifies this fixture, not all possible default-path consumers.

Independent commits must be tested with only their staged content and earlier commits: a full dirty checkout can mask missing protocol consumers or package files. This cleanup used snapshots to validate intermediate voice wiring before companion additions, then relocated the final runtime. Preserve unfinished physical acceptance separately from implementation commits; snapshot tests do not establish microphone quality or two-hour voice stability. See `reports/2026-10-21_commit_cleanup.md`.

P1 reuse (2026-12-26). Isolating SQLite alone still permits Chromium session selection and development dotenv to escape the fixture. `desktop/tests/isolated-desktop.cjs` sets userData before importing the production entry point. Offline tests copy built UI assets into a temporary app root with a clean HOME, data, workspace and mock keychain. The journal tests use a separate, non-forwarding loopback provider. Repeated checks of fresh sessions, restart, an old report index pointing at a previous workspace, and an archived v11 database passed. The relocated report reader derives paths from the validated local day and rejects links. No installed profile, physical microphone or packaged upgrade was exercised by these checks.

## T4: directory handles and bounded reads

Node path validation followed by a pathname write does not replace Python's descriptor-relative traversal. macOS `/dev/fd/N/child` was tried and returned ENOENT. The TS tool uses fixed Koffi bindings to `openat`, `mkdirat`, and directory enumeration instead; no model-supplied native symbol or library is accepted. Open each parent with NOFOLLOW, verify regular-file type and hard-link count before truncating, and keep writes exclusive for classified copies. Canonicalize existing ancestors of protected roots: `/var` and `/private/var` aliases otherwise produce mismatched protection prefixes. This implementation is qualified only on macOS arm64.

`readPrivate` now bounds bytes during reading and rejects FIFO without blocking, rather than relying solely on an earlier stat. Tests: `packages/service/src/tools.test.ts`; actual file tools ran in Electron through `qualification/ts-runtime/task-probe.cts`. Verified once, with isolated path/approval/symlink/hard-link/FIFO cases and native tool execution; arbitrary concurrent filesystem attackers and other platforms are not claimed covered.

## Preserve identity and native descriptor ownership (2026-10-21 T5)

A language port must preserve the serializer and text rules used by persisted identity, not only the parsed value. Pydantic float timestamp fields retain integral `.0`; Python Unicode casefold expands characters that JS lowercasing does not. Use the frozen legacy rules for old request hashes and UUID inputs. `projects.test.ts` and `relationship.test.ts` contain concrete compatibility checks; the static casefold table records Unicode 15.0 provenance. Do not apply this serialization rule indiscriminately to unrelated fields. Verified once.

In a Node worker with unmanaged descriptor tracking, calling `fs.closeSync` on a descriptor returned by native `openat` emitted “closed but not opened in unmanaged mode”. Keep close ownership aligned: the fixed libc wrapper closes its own descriptors; Node closes the root descriptors it opened. Full T5 isolated-worker regression passed without the warning. This evidence concerns macOS arm64, not an untested platform mapping.

## Legacy skill directory aliases (2026-10-21 T9)

The TS skill reader resolved legacy directory aliases, but the skill writer compared the stored pathname literally against the canonical workspace. `tests/test_knowledge_service.py::TestSkillLifecycle::test_legacy_path_alias_targets_same_managed_file` exposed the missing parity: disabling a skill failed both with a workspace alias and with macOS `/var` versus `/private/var` spelling. Two TS reproductions failed before the fix.

`SkillManager.path` now admits only aliases whose resolved parent and basename match the managed target. It normalizes the stored projection path and continues to use the guarded workspace writer; it does not write through the legacy alias. An unrelated external path is still rejected, and an absent body cannot be enabled. Tests in `packages/service/src/skills.test.ts` retain IDs and actual historical versions (5→6 without invented 1–4). Together with companion-content regressions, 13 checks passed once. This is compatibility for trusted stored path aliases, not permission to follow arbitrary links in file tools.
### Empty managed directories after disabling a skill (T9)

The old Python skill cleanup removed an empty skill directory; translating only file unlinking left that behavior behind. A dedicated `skills.test.ts` assertion reproduced the regression. The descriptor-relative file layer now uses Darwin `unlinkat` with `AT_REMOVEDIR` (`0x0080` in the local SDK), so the kernel rejects nonempty directories and no recursive cleanup can remove user notes. ENOENT/ENOTEMPTY are benign; other errors keep the projection operation pending. Re-enable recreates the projection from SQLite. Verified once on macOS arm64 with empty/nonempty/archive cases and tool regressions; flags are platform-specific and must not be copied into another OS backend.

## Legacy file authority during a language migration (2026-10-21 T9)

A SQLite import alone does not cover an old bootstrap that still admitted handwritten USER.md. Read the old composition path, not only repositories: the Python MemoryService constructor imported this file before writing projections. The TS bootstrap initially omitted it. Current `knowledge/legacy.ts` uses bounded descriptor-relative reads, checksummed exclusive private backups and a durable import marker. Batch rows and the marker commit together; projection writes happen afterward. Generated projections are never authoritative input, and removing all imported rows cannot enable reimport. Invalid historical question-word identities are deprecated without deleting unrelated facts.

An initial implementation wrapped the existing single-row repository save in another transaction; Store correctly rejected the implicit nesting. The repository now owns a batch transaction and the gateway sanitizes before admission. A SQL trigger failing the second insert proves rollback leaves no imported rows and preserves the handwritten source; retry, restart, forget, disabled migration, generated source and symlink cases passed once in `packages/service/src/knowledge.test.ts`. Full Node checks passed in both the workspace and an independent source snapshot. Backup files are rollback material, not future learning sources.
