<p align="center">
  <img src="ui/shared/brand/app-icon.png" width="88" alt="Press Check logo: a square ruler with a check mark">
</p>

<h1 align="center">Press Check</h1>

<p align="center"><b>Design review for agent-built UI, right inside Jira.</b><br>
It measures the screen your team (or your coding agent) built against the Figma frame,<br>
and keeps the work item out of <i>Done</i> until it actually matches.</p>

<p align="center">
  Atlassian Codegeist 2026 · Forge · Jira · Rovo · MCP
</p>

<p align="center">
  <img src="docs/screenshots/jira-panel.jpg" width="860" alt="Jira Cloud: the Press Check panel on a work item shows 77% match, Done locked, and four findings as Figma value to build value">
</p>

---

## Why we built this

Coding agents are now good at turning a Figma frame into a working screen. They are fast, confident, and almost right. The heading is a weight too bold. A gap is 16px where the designer drew 24. The grey is a shade off. A divider is missing.

None of this breaks a test, so it ships. Someone notices a week later, and a designer files a vague "spacing feels off" ticket that nobody can act on.

People used to catch this by squinting at two windows side by side. That doesn't scale when an agent can open twenty pull requests before lunch. So we built the reviewer into the place where the work is tracked.

> A *press check* is the moment a designer stands next to the printing press and compares the first sheets against the approved proof, before the whole run is printed. That is the job this app does for UI.

<sub>The Jira and Rovo pictures on this page were taken on a real Jira Cloud site on 22 December 2026.</sub>

## What it does, in one picture

```mermaid
flowchart LR
    A["Figma frame<br/>linked on the work item"] --> E
    B["Agent or developer<br/>builds the screen"] --> C["presscheck capture<br/>real Chromium render"]
    C -->|signed push| E["Press Check engine<br/>measures every element"]
    E --> P["Jira issue panel<br/>score + findings"]
    E --> G{"Anything blocking?"}
    G -->|yes| L["Done is locked"]
    G -->|no| D["Ready for Done"]
    L --> R["Agent reads the fix list<br/>via Rovo / MCP"]
    R --> B
    L --> H["…or a person accepts it<br/>with a written reason"]
    H --> D
```

Every build that gets pushed is measured the same way. The result shows up live in Jira, and the loop keeps going until the screen matches the design or a human signs off on the difference.

## A quick tour

### 1. The panel on every work item
A score, a clear lock, and the top findings written the way a designer reads them: **what · where · Figma → build**. Colour findings show the two colours instead of hex codes.

### 2. Review: see exactly what's off
<img src="docs/screenshots/jira-review.jpg" width="860" alt="Review screen: list of findings on the left, Figma design and build side by side with redlines in the middle, Figma 24px versus build 16px and the CSS fix on the right">

Side by side, overlay swipe, or a boxes view of everything that was measured. Redlines are drawn on both the Figma design and the build. The inspector shows the two values and a CSS fix you can paste straight in. A redline is only drawn when its length matches the measured value, so the picture can never disagree with the number.

Keyboard: `J` / `K` move, `A` accept, `C` copy the fix, `1`–`3` switch views, `F` zoom.

### 3. Live: watch the agent fix it
<img src="docs/screenshots/jira-live.jpg" width="860" alt="Live view on Jira Cloud: a signed push arrives as build 2, 77% to 100%, with a before and after swipe, the 12 fixed findings and the measured style changes">

Each push slides in as it happens (Forge Realtime), so you can watch a build go from 77% to 100%. Next to it you get a before/after swipe between any two builds, which findings were fixed, the style changes **measured** between the two captures, and a log of every push, agent tool call, acceptance and gate change.

### 4. The gate
<img src="docs/screenshots/jira-refuses-done.jpg" width="860" alt="Jira says: We couldn't move your work item. Press Check on AW-12: 12 blocking design differences still open: font weight, text colour, width and more.">

This is Jira's own message. The rule runs in the workflow, so it answers everyone the same way: a person on the board, a script, or an AI agent using the Jira API.

A Jira workflow validator stops the move to Done while blocking differences are open. That leaves two honest ways forward: let the agent fix it, or have a person accept the difference with a reason. The reason is kept with who wrote it and when.

The gate also checks that the build was measured against the right design. The pushed Figma file has to be the one linked on the work item (in its description or a remote link); another file blocks Done, and accepting differences doesn't clear that. A work item that links a Figma design but has no Press Check result can't go to Done either (admins can change that rule). The panel only says "Done locked" once the validator has actually run in that project; before that it says "Not ready for Done", because without the workflow rule nothing is locked.

### 5. Ask Rovo
<img src="docs/screenshots/jira-rovo.jpg" width="860" alt="Rovo chat in Jira with the Press Check agent: 12 blocking differences, each with the measured value, the design value, the CSS fix and the selector">

The Press Check agent answers from the stored measurements, so the numbers in the chat are the numbers in the panel. Ask it to accept a difference and it needs your reason, and then Rovo shows a **Please review** card and waits for a person to confirm:

<img src="docs/screenshots/jira-rovo-accept.jpg" width="860" alt="Rovo asks a person to review before it accepts a difference, showing the work item, the reason and the difference id">

Outside agents (MCP) can read the findings but can't accept anything.

### 6. Try to break it
<img src="docs/screenshots/08-tamper-lab.png" width="860" alt="Lab: the sample pricing page rendered live, with three planted mistakes revealed and all three caught">

The Lab renders a sample page live in your own browser. Click anything and change it, or press **Plant 3 mistakes** to have it hide three random ones. Then look at what Press Check found and hit **Reveal**. It's the same capture script and the same engine the server uses. Nothing is simulated.

### 7. Layers and Proof
<p>
  <img src="docs/screenshots/06-design-tree.png" width="425" alt="Layers view: the Figma layer tree with status dots and auto layout padding and gaps drawn on the frame">
  <img src="docs/screenshots/07-proof.png" width="425" alt="Proof view: 96.8% caught on unseen screens, 57.1% for pixel diff, 180 of 180 caught three at a time, and an identical result when re-run in the browser">
</p>

**Layers** shows the Figma tree the way Press Check read it, with auto layout drawn on the frame. **Proof** shows the headline numbers, and **Run it here** re-runs the check in your browser on the exact same inputs. You get an identical result, down to the fingerprint.

## How the measuring works

This isn't a pixel diff, and it isn't an AI looking at screenshots. It is geometry:

```mermaid
flowchart TB
    subgraph Design
      F["Figma REST JSON"] --> N1["Normalise layers<br/>text · boxes · icons · dividers"]
      N1 --> T["Auto layout tree<br/>gaps · padding · alignment"]
    end
    subgraph Build
      W["Built page in Chromium"] --> N2["Capture every visible element<br/>computed styles, real line boxes"]
    end
    T --> M["Match elements<br/>Hungarian assignment"]
    N2 --> M
    M --> C["Compare<br/>spacing as relations, CIEDE2000 colour,<br/>type, size, radius, presence"]
    C --> RC["Find root causes<br/>knock-on effects point to their cause"]
    RC --> O["Findings + CSS fixes<br/>using your own design tokens"]
```

Some of the choices that make it trustworthy:

- **Spacing is measured as relationships from the Figma auto layout tree**, not as absolute positions. One wrong margin is one finding, not twenty things that "moved".
- **Root causes come first.** If the card's padding is wrong, the things it pushed around show up as side effects of that one finding.
- **Colour uses CIEDE2000**, the CIE's formula for how different two colours look to people. The default tolerance is ΔE 2, and you can change it per team.
- **Fixes speak your codebase's language.** If the build has a design token for the right value, the fix uses `var(--your-token)`. Spacing fixes name the element that actually holds the space (or its parent's gap), and we re-measured them in the browser: [7 of 8 fix the finding](docs/RESULTS.md).
- **Pushes are signed** (HMAC-SHA256 with a timestamp and a single-use nonce), so nobody can fake a passing build.

## Does it actually work? The numbers

We tried to make this hard to fool ourselves about. Before the main test, the engine's file hashes were written into [`docs/PREREG.md`](docs/PREREG.md) and the test screens were written after that, so the engine never saw them. Then we planted mistakes into real Chromium renders and counted. (The git history was created later in one batch, so git timestamps don't prove that order; the hashes in the file are the record. Later changes are recorded the same way in [`docs/CAPTURE-v4.1.md`](docs/CAPTURE-v4.1.md) and [`docs/CHANGE-v4.2.md`](docs/CHANGE-v4.2.md).)

| Test | Planted mistakes | Press Check caught | Pixel diff vs the design image |
|---|---|---|---|
| **Pre-registered, unseen screens** | 126 | **96.8%** (95% CI 92–99%) | 57.1% |
| Fresh screen, written after the next freeze | 71 | **100%** (95–100%) | 23.9% |
| Current engine (v4.2), all six screens, one mistake at a time (post-hoc: every screen had been seen) | 375 | **100%** | 38.4% |
| Current engine, the same six screens laid out by Figma itself (post-hoc, our own samples) | 375 | **99.7%** (374) | 38.4% (same images) |
| Three mistakes at once, live in the browser (development screens, post-hoc: v4.2 fixed the one miss of the earlier run) | 180 | **180** (v4: 179) | n/a |

Six of the 381 planted changes turned out to be invisible: a corner radius bigger than half the element draws exactly like half of it, so an 8px dot with a 6, 8 or 12px radius looks like the design. Three of them are in the pre-registered set. Engine v1 compared the written value and counted them as caught; the current engine compares what's drawn and doesn't report them, so they're listed and not counted. Without them, v1's result is 119 of 123 (96.7%) and the fresh screen is 68 of 68.

Pixel diff against an approved earlier build does better (83.3% and 78.9%), but it needs a build that already matches and still can't say what changed or by how much. Every miss is listed with the exact planted change in [`docs/evidence/`](docs/evidence). The maths is cross-checked against independent libraries: CIEDE2000 against colour-science, and the element matching against SciPy.

Before submitting we ran a bug hunt over the whole codebase, then had the fixes reviewed again by a pass that hadn't written them, which found more. Every problem either round reproduced is fixed and has a test in [`test/regressions.test.js`](test/regressions.test.js) or [`test/forge.test.js`](test/forge.test.js); [`docs/CHANGE-v4.2.md`](docs/CHANGE-v4.2.md) lists the engine changes.

What we haven't proven yet, said plainly:
- No test yet on another designer's file. The six screens were also rebuilt as native frames in Figma and tested against the layout Figma measured ([`bench/figma-real/`](bench/figma-real)), but they are still our samples, and that data was read through Figma's Plugin API, not downloaded from the REST API the CLI uses.
- Everything was measured in Chromium.
- Figma links are read from the work item's description, environment and remote links. A design attached only through another app's own panel isn't seen, and the check compares the Figma file and frame IDs, not the design's content.
- The automated tests run the Forge parts against local stand-ins (storage, realtime, Jira calls). MCP access for outside agents is a Forge Preview feature, off until a site admin turns it on.
- Text with mixed inline styles in one block is compared as one text.

Full tables for every run are in [`docs/RESULTS.md`](docs/RESULTS.md), and [`docs/VERIFIED.md`](docs/VERIFIED.md) keeps the list of what is and isn't verified.

## How it fits together

```mermaid
sequenceDiagram
    participant Dev as Agent / CI
    participant CLI as presscheck CLI
    participant WT as Forge web trigger
    participant Svc as Press Check service
    participant UI as Jira (panel · live · review)
    Dev->>CLI: capture the preview URL
    CLI->>WT: signed push (design + capture + screenshot)
    WT->>Svc: verify signature, then measure
    Svc-->>UI: realtime nudge, no data in the event
    UI->>Svc: re-read through permission-checked resolvers
    Dev->>Svc: list-deviations / get-design-spec (Rovo or MCP)
    Dev->>CLI: fix the CSS, push again
```

It's a Forge app with no outside servers: no egress permissions, a static-response web trigger and Forge storage, which is what Atlassian's Runs on Atlassian programme asks for. People use it with their Jira account, so there's no second login.

| Piece | Where |
|---|---|
| Measuring engine (no dependencies) | [`src/core/`](src/core) |
| Forge app: service, storage, resolvers | [`src/forge/`](src/forge), [`src/index.js`](src/index.js), [`manifest.yml`](manifest.yml) |
| Jira UI (panel, review, live, layers, proof, lab, admin) | [`ui/`](ui) → built to `static/` |
| CLI: capture, figma, check, push | [`cli/`](cli) |
| Benchmark, sample screens, evidence | [`bench/`](bench), [`docs/evidence/`](docs/evidence) |
| Tests (unit, property, service, browser) | [`test/`](test) |

## Try it

**Without an Atlassian site**, everything runs locally with real data:

```bash
npm ci
npx playwright install chromium
npm run preview                    # open http://127.0.0.1:4320/jira/?issue=PC-1
node scripts/demo-agent.mjs PC-1   # second terminal: watch builds stream into Live
```

`demo-agent.mjs` is a scripted stand-in for a coding agent. It fixes the sample one rule at a time and pushes a signed build after each fix.

**On Jira Cloud:**

```bash
npm i -g @forge/cli && forge login
forge register && forge deploy && forge install
```

Then go to **Jira settings → Apps → Press Check → Load sample project**, open one of the new work items, and the whole flow works with no Figma file or CLI. Judges: see [`docs/JUDGE_SETUP.md`](docs/JUDGE_SETUP.md).

**Check everything yourself:**

```bash
npm run verify       # builds the UI, runs the test suite, scans for faked results
npm run bench        # the full benchmark, about 6–7 minutes
npm run crosscheck   # the maths against Python libraries (needs python with colour-science and scipy)
npm run check:forge-bundle   # bundles the backend with the Forge CLI's webpack and loads every handler
```

## Licence

MIT. The bundled Inter font is under the SIL Open Font Licence. Press Check is an independent project and isn't affiliated with Figma.

<sub>Built for Codegeist 2026 by Harshit Aryan (<a href="https://github.com/PROSTLE">@PROSTLE</a>).</sub>
