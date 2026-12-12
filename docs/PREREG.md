# Press Check benchmark: pre-registration

Written **2026-12-11 20:18 UTC (12 Dec 01:48 IST)**, before the benchmark harness, the injection target lists or the held-out screens existed.
Nothing in the engine may change between this file and the benchmark run. If it does, the run is labelled "post-hoc" and the change is listed.

## 1. Frozen engine (SHA-256)

```
588a3e5100b25194087df76e3da766e2bb6505ff7853e996a0a2299508bb5494  src/core/color.js
0f9364774ff1b7831668ef572736e8d48c0f9f170fdd7477110197b4f8ec2e6e  src/core/compare.js
7548392541789e9f567fc29f30cf4ae95d42f90df94625189a82db5ce661f1a6  src/core/hungarian.js
9abb4cbd0c959904d5299a256917b46a97ae2dad5c90e2a3e9695bce9c1456d1  src/core/index.js
7e7913a4be67784f903e04813484fcdaca3f0ab6551839c8e35de520327f08d7  src/core/normalize-dom.js
b6c7be978c3f77dd0d9ff5f5d2298c2ead65b833ed439e213aa041d204a93e66  src/core/normalize-figma.js
23dda052122b9ff1e3b613bbeb0f46c889446243dd3f43820f62ea7a6969472a  src/core/relations.js
a6731c41c4b1b2252f6422b08d83c713758557a23e8278e5775091061cbff912  src/core/structure.js
3de9b60e035382f4fdb9f2fada355c7683f81f21223ee97f974eeb04dc2f8fa5  cli/capture-script.js
87a39c8e737ee8d94e96aecb2afe95f101294fb552e3e871eecbe38676598fdd  cli/capture.mjs
```

The benchmark script re-hashes these files and refuses to label a run "pre-registered" if any hash differs.

## 2. What was already seen (honest disclosure)

- **Development screens:** `sign-in`, `pricing`, `settings`. The engine was developed against their clean builds and against **11 hand-picked injections** (listed in `docs/evidence/dev-log.md`). Results on these screens are reported separately and are optimistic.
- **Held-out screens:** `checkout` and `inbox`. Their design specs, HTML builds and target lists are written after this file. The engine is not run on them before the benchmark. Only build screenshots may be looked at, to confirm the pages render.

## 3. Design snapshots

Design side = Figma REST-format JSON generated from a spec by `bench/design-kit.mjs` (a Figma auto-layout model; text measured with Chromium canvas and the bundled Inter font). **These are not exports from a real Figma file.** Real-Figma validation is a separate, later test.

## 4. Injections

Every target in `bench/screens/<screen>.targets.json` is mutated at every size below. There is no sampling, so no selection.

| Family | Mutation | Sizes |
|---|---|---|
| spacing | CSS padding / margin / gap property on the target | +2, +4, +8 px |
| font-size | `font-size` | +1, +2, +4 px |
| font-weight | `font-weight` | +100, +200, +300 (capped at 700; from 700 → 400, 500, 600) |
| color | text `color` shifted in CIE L* to reach ΔE2000 ≈ | 3, 6, 12 |
| background | `background-color` shifted the same way | 3, 6, 12 |
| radius | `border-radius` | +2, +4, +8 px |
| height | `height` of fixed-height controls | +3, +6, +10 px |
| remove | `display: none` | once |
| text | last word of the text replaced with another word | once |

Each injected colour's actual ΔE2000 after rounding to 8-bit is recomputed and also checked with colour-science.

## 5. Scoring rules

- **Target set:** design elements whose clean-run match has the target's selector, or a descendant selector.
- **Detected:** at least one non-consequence finding whose design elements (owner, relation members, container) intersect the target set, and whose kind fits the family:

  | Family | Accepted kinds |
  |---|---|
  | spacing | spacing, size, position |
  | font-size | `font-size` |
  | font-weight | `font-weight` |
  | color | colour on text |
  | background | `background` or `divider-color` |
  | radius | radius |
  | height | height (size) |
  | remove | missing |
  | text | text |

- **Value correct:** the detected finding's delta equals the injected delta:
  - within 1 px for spacing and height;
  - exactly for font-size and weight;
  - within 0.5 for ΔE;
  - for remove and text, being detected counts as correct.
- **False findings per case:** non-consequence findings that touch no target element and were not already present in that screen's clean run.
- **Clean-screen findings:** every finding on an unmodified build. On held-out screens each is classified by reading the CSS: *true* if the CSS sets a value different from the spec value it implements, otherwise *false*.
- **Intervals:** 95% Wilson score intervals for all rates.

## 6. Baseline: pixel diff (pixelmatch 7, threshold 0.1)

- **A. Against the design image** (what design QA has to do): the reference is the design PNG rendered from the snapshot by `bench/render-design.js`. A screen is flagged if the differing pixels exceed T.
  - T = 1.25 × the largest differing-pixel count over the three clean development screens, fixed before any injected case runs.
  - Localised = at least 10 differing pixels inside the target's clean build box grown by 8 px.
- **B. Against the clean build** (visual-regression best case; needs an approved build, not a design): flagged if any pixel differs.
- Pixel diff cannot say which property changed or by how much, so its "value correct" is 0 by construction. It is not scored, only stated.

## 7. Kill gate (from the plan)

On held-out screens, Press Check must reach **≥ 80% recall on spacing, colour and type injections** (font-size, font-weight, color) and **≤ 2 false findings per clean screen**. If it fails, scope is cut to colour + typography and this is reported.
