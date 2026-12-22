# The details

The [README](../README.md) is the short version. This page has the parts a careful reader will ask about: how the measuring works, every result with its caveats, what the gate checks, and where the code is.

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
- **Fixes speak your codebase's language.** If the build has a design token for the right value, the fix uses `var(--your-token)`. Spacing fixes name the element that actually holds the space (or its parent's gap), and I re-measured them in the browser: [7 of 8 fix the finding](RESULTS.md).
- **Pushes are signed** (HMAC-SHA256 with a timestamp and a single-use nonce), so nobody can fake a passing build.

## Does it actually work? The numbers

I tried to make this hard to fool myself about. Before the main test, the engine's file hashes were written into [`docs/PREREG.md`](PREREG.md) and the test screens were written after that, so the engine never saw them. Then I planted mistakes into real Chromium renders and counted. (The git history was created later in one batch, so git timestamps don't prove that order; the hashes in the file are the record. Later changes are recorded the same way in [`docs/CAPTURE-v4.1.md`](CAPTURE-v4.1.md) and [`docs/CHANGE-v4.2.md`](CHANGE-v4.2.md).)

| Test | Planted mistakes | Press Check caught | Pixel diff vs the design image |
|---|---|---|---|
| **Pre-registered, unseen screens** | 126 | **96.8%** (95% CI 92–99%) | 57.1% |
| Fresh screen, written after the next freeze | 71 | **100%** (95–100%) | 23.9% |
| Current engine (v4.2), all six screens, one mistake at a time (post-hoc: every screen had been seen) | 375 | **100%** | 38.4% |
| Current engine, the same six screens laid out by Figma itself (post-hoc, my own samples) | 375 | **99.7%** (374) | 38.4% (same images) |
| Three mistakes at once, live in the browser (development screens, post-hoc: v4.2 fixed the one miss of the earlier run) | 180 | **180** (v4: 179) | n/a |

Six of the 381 planted changes turned out to be invisible: a corner radius bigger than half the element draws exactly like half of it, so an 8px dot with a 6, 8 or 12px radius looks like the design. Three of them are in the pre-registered set. Engine v1 compared the written value and counted them as caught; the current engine compares what's drawn and doesn't report them, so they're listed and not counted. Without them, v1's result is 119 of 123 (96.7%) and the fresh screen is 68 of 68.

Pixel diff against an approved earlier build does better (83.3% and 78.9%), but it needs a build that already matches and still can't say what changed or by how much. Every miss is listed with the exact planted change in [`docs/evidence/`](evidence). The maths is cross-checked against independent libraries: CIEDE2000 against colour-science, and the element matching against SciPy.

Before submitting I ran a bug hunt over the whole codebase, then had the fixes reviewed again by a pass that hadn't written them, which found more. Every problem either round reproduced is fixed and has a test in [`test/regressions.test.js`](../test/regressions.test.js) or [`test/forge.test.js`](../test/forge.test.js); [`docs/CHANGE-v4.2.md`](CHANGE-v4.2.md) lists the engine changes.

What isn't proven yet:
- No test yet on another designer's file. The six screens were also rebuilt as native frames in Figma and tested against the layout Figma measured ([`bench/figma-real/`](../bench/figma-real)), but they are still my samples, and that data was read through Figma's Plugin API, not downloaded from the REST API the CLI uses.
- Everything was measured in Chromium.
- Figma links are read from the work item's description, environment and remote links. A design attached only through another app's own panel isn't seen, and the check compares the Figma file and frame IDs, not the design's content.
- The automated tests run the Forge parts against local stand-ins (storage, realtime, Jira calls). MCP access for outside agents is a Forge Preview feature, off until a site admin turns it on.
- Text with mixed inline styles in one block is compared as one text.

Full tables for every run are in [`docs/RESULTS.md`](RESULTS.md), and [`docs/VERIFIED.md`](VERIFIED.md) keeps the list of what is and isn't verified.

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
| Measuring engine (no dependencies) | [`src/core/`](../src/core) |
| Forge app: service, storage, resolvers | [`src/forge/`](../src/forge), [`src/index.js`](../src/index.js), [`manifest.yml`](../manifest.yml) |
| Jira UI (panel, review, live, layers, proof, lab, admin) | [`ui/`](../ui) → built to `static/` |
| CLI: capture, figma, check, push | [`cli/`](../cli) |
| Benchmark, sample screens, evidence | [`bench/`](../bench), [`docs/evidence/`](evidence) |
| Tests (unit, property, service, browser) | [`test/`](../test) |

## What the gate checks

The gate also checks that the build was measured against the right design. The pushed Figma file has to be the one linked on the work item (in its description or a remote link); another file blocks Done, and accepting differences doesn't clear that. A work item that links a Figma design but has no Press Check result can't go to Done either (admins can change that rule). The panel only says "Done locked" once the validator has actually run in that project; before that it says "Not ready for Done", because without the workflow rule nothing is locked.

## Review shortcuts

`J` / `K` move between findings, `A` accept, `C` copy the fix, `1` to `3` switch between side by side, overlay and boxes, `F` zoom to the finding. A line is only drawn on the picture when its length matches the measured value, so the picture and the number can't disagree.
