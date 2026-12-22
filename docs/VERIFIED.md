# Verified vs not verified (updated 22 Dec 2026)

## Verified, with evidence
| Claim | Evidence |
|---|---|
| Detects injected deviations: 96.8% on held-out screens (v1, pre-registered), 100% on the fresh held-out screen (v2); v3 change cost no detections (post-hoc, 381 cases) | `docs/evidence/benchmark-v1-preregistered.txt`, `benchmark-v2.txt`, `benchmark-v3.txt`, `bench/results/*/cases.jsonl` |
| Engine frozen before each run | `docs/PREREG.md`, `PREREG-v2.md`, `PREREG-v3.md`; the harness re-hashes and labels every run |
| Held-out screens written after the freeze, never run before the benchmark | `docs/evidence/heldout-hashes.txt`, `PREREG-v2.md` (profile hashes) |
| What was tuned during development | `docs/evidence/dev-log.md` |
| CIEDE2000 correct | Sharma et al. pairs in `test/color.test.js`; colour-science cross-check (`npm run crosscheck`) |
| Injected colours have the stated ΔE | `docs/evidence/injected-colours-crosscheck.txt` (max difference vs colour-science 0.001) |
| Assignment solver optimal | brute force (300 random cases) + scipy (300 matrices up to 25×25) |
| Chrome line-box model | `docs/evidence/line-box-probe.txt` |
| Signed web trigger rejects tampering, replays, stale and malformed requests | `test/cli.test.js`, `test/forge.test.js` |
| Validator blocks while blocking differences are open; accept with a reason unblocks it; "always" scope carries over | `test/forge.test.js` |
| Sample project flow works end to end on the real service | `test/forge.test.js`, `test/ui.test.js` (browser) |
| Manifest is valid against Atlassian's `@forge/manifest` JSON schema; every handler and resource exists | `test/manifest.test.js` |
| No faked results in shipped code | `npm run no-fakes` |
| v4 root-cause change lost no detections (post-hoc, 381 cases) | `docs/evidence/benchmark-v4.txt` (identical to v3) |
| Three simultaneous mistakes are caught as root causes 179/180 times (seeded, live page in Chromium) | `docs/evidence/lab-mystery.txt`, `bench/lab-mystery.mjs` |
| The tamper lab's untouched sample pages measure 100% in the browser at DPR 1, 1.25, 1.5 and 2 (Chromium) | `docs/evidence/lab-dpr.txt`, `bench/lab-dpr.mjs` |
| Live workspace updates without reload when a signed push arrives | `test/ui.test.js` (SSE stand-in for Forge Realtime) |
| Re-running the engine in the browser reproduces the stored result fingerprint | `test/ui.test.js`, `test/live.test.js` |
| The measured build diff names the real CSS changes of the sample's first build | `test/live.test.js` |
| Realtime events carry no work-item data (only type, check id, time) | `test/live.test.js` |
| Proof view numbers equal the evidence files | `test/benchmark-summary.test.js` |
| The Forge backend bundles with the Forge CLI's own webpack config and every handler loads (an earlier version crashed on startup there while the Node tests passed) | `npm run check:forge-bundle` (Forge CLI 16.2.0, run on Linux and on Windows) |
| Two pushes for the same work item at the same moment get different build numbers and both stay in history; a push that can't get the lock answers 503 and leaves nothing behind; a stale lock is taken over | `test/forge.test.js` (the first test fails on the code before the fix) |
| Approvals use valid Forge storage keys and apply only to the same design and values, and to the build the person reviewed; a shared approval can be undone from any work item it applies to (removing it only makes the gate stricter), and the activity log records where it was made | `test/forge.test.js` |
| Spacing fix suggestions fix the finding in the real page: 7 of 8 on the samples (the old suggestion: 0 of 8) | `docs/evidence/fix-suggestions.txt`, `bench/fix-suggestions.mjs` |
| Italic is compared (engine v4.2): 110 of 110 text elements on the six screens | `test/engine.test.js`; `docs/evidence/italic-check.txt` (real pages) |
| Engine v4.2 lost no detections and adds no false findings (post-hoc, 375 counted cases, 6 planted radius changes that render identically listed separately) | `docs/evidence/benchmark-v4.2.txt` (same misses, false findings and wrong values as v4) |
| Every problem reproduced in the 22 Dec bug hunt and in the second review of its fixes is fixed: side effects can't be bigger than their cause and must point the right way, gaps explain spacing only on their own axis, container sizes only by changes inside them, page background (including full-page wrappers), radii as rendered (elliptical corners, pills), border sides, gradients, text-transform and capitalize as Chromium renders them, hidden text without dropping `display: contents` content, Title Case, negative padding, empty designs, stable approvals for extra elements, the build diff, and Rovo acting on the named work item | `test/regressions.test.js` (its first 25 tests, real Chromium where the problem is in the page; all but the `display: contents` one fail on the v4.1 code, and that one guards a problem only the first draft of the fixes had), `docs/CHANGE-v4.2.md` |
| Layouts measured by Figma itself: matching builds of seven screens have no findings, and 374 of 375 planted mistakes are caught on the six benchmark screens (post-hoc; our own samples, read through the Plugin API) | `docs/evidence/benchmark-figma-real.txt`, `bench/figma-real/README.md`, `test/regressions.test.js` |
| The four problems that first Figma test and its review found (text drawn at another width reported as spacing, an omitted `strokeWeight` read as 0, a page with a 0px-high `<body>` captured as empty, four unequal border sides) are fixed | `test/regressions.test.js` (8 more tests: these four fail on the code before, the other four check that the text rule doesn't hide real mistakes) |
| Figma's own Title Case matches our rule on the 10 words checked (Sign-In, E-Mail, (Beta), And/Or, O'neil's, Don't, Hello_world, A.B, 3rd, Über) | `docs/evidence/figma-title-case.png` |
| Storage: a chunked value written halfway, or read during a write, is never seen as a mix of two versions; a failing store makes a lock wait and give up instead of spinning; two callers can't both take over a stale lock, and a takeover whose delete fails doesn't leave the lock stuck; accept and undo act on the build on screen | `test/forge.test.js` (all but the takeover-retry test fail on the code before the review; that one guards a problem only the first draft of the fix had) |
| Three simultaneous mistakes: 180 of 180 with engine v4.2 (post-hoc: the v4 miss was fixed after it was found), and 900 of 900 over 300 rounds; each finding counts for one mistake only | `docs/evidence/lab-mystery-v4.2.txt`, `lab-mystery-v4.2-100-rounds.txt`, `test/regressions.test.js` |
| The pushed design must be the Figma file linked on the work item; another file, or no Figma source while the item links one, blocks Done; a "sample" flag in a pushed design is ignored | `test/forge.test.js` (link parsing, all statuses, validator message) |
| Work items with no result follow the admin rule (block if the item links Figma, always, never) | `test/forge.test.js` |
| The panel says "Done locked" only after the validator has run in the project | `test/forge.test.js`, `test/ui.test.js` (the local Jira page's "Move to Done" runs the real validator) |
| Filled password fields are not stored; tall pages are captured in full | `test/ui.test.js` |
| The CLI runs from GitHub with `npx github:PROSTLE/presscheck` and through npm's bin link | `test/cli.test.js`; run from GitHub on 22 Dec |
| The tests pass on Windows as well as Linux (LF line endings are forced so the engine fingerprint matches) | `npm run verify` on Windows 11, Node 24.22.3 |
| **On real Jira Cloud (22 Dec 2026, two sites, app versions 2.1.0 to 2.3.0):** `forge lint` finds no issues; the app deploys and installs; the Forge CLI calls each deployed version "eligible for the Runs on Atlassian program" | Forge CLI 16.2.0 output |
| Real Jira refuses the move to Done and shows which kinds of difference are open, both from the status menu and when an AI agent tries it through Atlassian's own MCP connector | `docs/screenshots/jira-refuses-done.jpg` |
| Real Jira: sample project, panel, Review, accepting with a reason, Apply fixed build, 93% to 100%, then Done is allowed | Clicked through in Chrome on AW-9 to AW-14 |
| Real Jira: a signed push from a laptop is accepted by the web trigger, and the open Live view shows the new build without a reload, about a second after the push command ends (Forge Realtime) | `docs/screenshots/jira-live.jpg` (four pushes, two of them timed) |
| Real Jira: the Lab runs inside Forge's content security policy; Plant 3 mistakes caught 3 of 3 in both rounds tried | Clicked through on AW-10 and AW-13 |
| The Rovo agent answers with the app's own numbers, fixes and selectors; accepting a difference in Rovo needs a reason and a confirmation click, and is then stored (`api.asUser()` works inside a Rovo action) | `docs/evidence/rovo-on-jira.txt`, `docs/screenshots/jira-rovo.jpg`, `jira-rovo-accept.jpg` |

## Not verified yet
| Item | Why / how to close it |
|---|---|
| Agent "via" label (Rovo vs MCP) | Guessed from the payload shape (`context.jira` present = Rovo). Stored, not shown in the UI. |
| Dark theme on a real site | Uses Atlassian tokens via `view.theme.enable()`; checked locally only. The real-site test was in the light theme. |
| Another designer's Figma file, and a live REST response | The layouts in `bench/figma-real/` were measured by Figma but built from our samples and read through the Plugin API. Export 2–3 real frames (`presscheck figma`, needs FIGMA_TOKEN) and run `presscheck check` against real builds. |
| Rovo agent answer quality beyond a few questions | Two work items and three questions tried on a real site. Rovo writes the sentences, so the wording can change between runs. |
| An outside coding agent reading the findings over MCP on a real site | The tools are deployed, but a site admin has to turn them on and the agent has to sign in. Not tried yet. |
| Browsers other than Chromium | Line-box maths follows Chrome; Firefox/WebKit untested. |
| Marketplace listing (bonus prize) | Needs a partner account; not started. |
| Name "Press Check" free on the Marketplace | Not checked. |
| Capture of mixed inline styles in one text block | Known limitation: compared as one text. |
| Figma links added by other apps | Press Check reads the description, environment and remote links. Whether a given Figma integration stores its link there (rather than only in its own panel) is not verified. |
| Locks on real Forge storage under load | Written to the documented `keyPolicy: 'FAIL_IF_EXISTS'`; pushes work on a real site, but two pushes at the same moment were only tested on the in-memory store. |
| `api.asUser()` in MCP tool calls | Works in Rovo actions (see above); not tried over MCP. |
