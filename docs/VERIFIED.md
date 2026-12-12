# Verified vs not verified (12 Dec 2026, after the UI build)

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

## Not verified yet
| Item | Why / how to close it |
|---|---|
| `forge lint` / `forge deploy` / install on a real site | Needs your Atlassian login (`forge login`). The first deploy is the real test of the module wiring (Modal resource, validator, webtrigger `urlFormat`, `rovo:mcp`). |
| Forge Realtime on a real site | `publishGlobal` from the web trigger and `subscribeGlobal` in Custom UI are written per the docs (GA), but only tested with the local SSE stand-in. If it fails, the UI falls back to 15 s polling by itself. |
| Tamper lab inside Forge's CSP | The lab uses a same-origin `srcdoc` frame with the sample's `<style>` blocks (manifest adds `content.styles: unsafe-inline`) and loads `capture-runner.js` from the app's own origin. Confirm on first deploy. |
| Agent "via" label (Rovo vs MCP) | Guessed from the payload shape (`context.jira` present = Rovo). Stored, not shown in the UI. |
| Dark theme on a real site | Uses Atlassian tokens via `view.theme.enable()`; checked locally with built-in dark fallbacks only. |
| `"type": "module"` in package.json with the Forge bundler | Expected to work; confirm on the first `forge deploy`. |
| Real Figma files | Sample designs come from our own auto-layout model in Figma REST format. Export 2–3 real frames (`presscheck figma`, needs FIGMA_TOKEN) and run `presscheck check` against real builds. |
| Rovo agent answer quality | Run the conversation starters by hand on a site and record transcripts. |
| A coding agent fixing over MCP (the video climax) | Needs the deployed app with MCP enabled, plus Claude Code or Cursor connected. |
| Browsers other than Chromium | Line-box maths follows Chrome; Firefox/WebKit untested. |
| Marketplace listing (bonus prize) | Needs a partner account; not started. |
| Name "Press Check" free on the Marketplace | Not checked. |
| Capture of mixed inline styles in one text block | Known limitation: compared as one text. |
