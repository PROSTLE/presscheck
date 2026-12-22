# Engine change v4.2

A post-hoc revision made on 22 Dec 2026, after an independent bug hunt reproduced each problem below in Chromium. All six test screens had been seen before, so these runs are not new unseen-screen tests; the v1 to v4.1 results stay as they were.

## What changed

Comparison (`src/core/compare.js`):
- **Side effects can't be bigger than their cause.** A spacing change counted as a knock-on of a size change on the same element no matter the size; a 2px line-height change hid a 30px padding mistake and opened the gate. Now it only counts when the elements grew or shrank on that axis by at least as much as the spacing changed (plus the spacing tolerance).
- **A gap explains a group's relation only on its own axis and only up to its own change.** A 2px horizontal gap between tabs used to explain a 30px vertical gap above the tab row.
- **A container's size change is filed only under spacing measured inside it.** A relation used to count as inside when any one of its items was inside, so the gap above a field (which spans the field's label, input and placeholder) turned the input's own height change into a side effect. This was the tamper lab's only miss (sign-in, round 15).
- **Italic is compared** (Figma `style.italic` vs computed `font-style`), like weight.
- **Page background is compared** (the frame's fill vs the page's background). The root used to be skipped, so a page painted another colour scored 100%.
- **Corner radii are compared as rendered.** CSS and Figma scale radii down when they don't fit, so `9999px` and `50%` on a pill or a dot render the same as half the height and are no longer reported.
- **Which sides carry a border** is compared (a boxed input changed to an underline used to pass).
- **Gradient fills**: a gradient box is matched as a box (its size, radius and padding are checked); a gradient on one side only is reported. Gradient stops are not compared. (`src/core/structure.js` no longer drops a gradient box as unpainted; before, a button with a gradient was reported as missing.)
- **Extra elements keep a stable identity** (their text, or tag and size), so an approval survives an unrelated element being inserted earlier on the page.
- **No negative padding in fixes.** When an inset is too big but the container's padding is smaller than the excess, the fix says the space comes from the item's margin.
- **An empty design no longer scores 100%** when the build has content.

Design side (`src/core/normalize-figma.js`): Title Case capitalises the first letter after whitespace (it capitalised after apostrophes and before non-ASCII letters: "Team'S", "üBer"); gradient fills make a box; per-side stroke weights are kept. Build side (`src/core/normalize-dom.js`): border sides and gradient flags are passed through.

Capture (`cli/capture-script.js`): `font-style: oblique` counts as italic; percentage radii resolve against the box; border sides are recorded; a CSS gradient is a box rather than an image; text-transform is applied to loose text and to input values and placeholders (the browser hands those back untransformed); screen-reader-only text and elements parked off the page are skipped; a child that sets `visibility: visible` inside a hidden parent is captured.

Unchanged: the matching algorithm, which relations are measured, the colour maths, and the severities and scoring of everything not listed.

## Benchmark protocol note
From v4.2 the benchmark records planted radius changes that render identically (a radius beyond half the element) and does not count them, because no engine that compares what is on screen can or should report them (`bench/run-benchmark.mjs`). There are 6 such plants among the 381: an 8px dot's radius set to 6, 8 and 12px on inbox (in the v1 pre-registered set) and a 24px pill chip's radius set to 14, 16 and 20px on profile (the v2 fresh screen). Earlier engines compared the written value and counted them as caught. Without them, v1 is 119 of 123 (96.7%; the pre-registered headline stays 96.8%, 122 of 126) and v2 is 68 of 68 (100%).

`docs/evidence/benchmark-v4.2.txt` re-runs the full benchmark with this engine; `docs/evidence/lab-mystery-v4.2.txt` re-runs three mistakes at once; `docs/evidence/italic-check.txt` checks italic on every text element of the six screens. `test/regressions.test.js` turns each reproduced problem into a test (in real Chromium where the problem is in the page); all of them fail on the v4.1 code.

## SHA-256
```
588a3e5100b25194087df76e3da766e2bb6505ff7853e996a0a2299508bb5494  src/core/color.js
c22357eb90d7249516c515efb9252347abb4b2d2985ba190c6d0fde104205366  src/core/compare.js
7548392541789e9f567fc29f30cf4ae95d42f90df94625189a82db5ce661f1a6  src/core/hungarian.js
9abb4cbd0c959904d5299a256917b46a97ae2dad5c90e2a3e9695bce9c1456d1  src/core/index.js
ffd7ac01aba94cb60a9520df1a0c293d353daafc9b5a508a39eea18220be87d7  src/core/normalize-dom.js
b067dded7b1d839199d216044ab749a933cb4281f93baf7641d6c93de555a4ce  src/core/normalize-figma.js
665630da6f27df087ba782a202c481d1913bb3ec55e0dea6f0adcead2e39d4e9  src/core/relations.js
dbbc76b0e43bbe473a03bd37d71fa6dba5cf7eeb86415a89a1815a01e13fd2fa  src/core/structure.js
14610a88174527a974900fd486e8177b8777e5329c8d738d1b53ab11094a4619  cli/capture-script.js
1f208c9bdadafb9ee5ff6e525cef6d1281d6fb0528a556fda36b2d68ce3fce07  cli/capture.mjs
```
