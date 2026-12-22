# Engine change v4.2

A post-hoc revision made on 22 Dec 2026. An independent bug hunt reproduced each problem below in Chromium; a second, independent review of the fixes found further problems (marked "review"), which are fixed too. All six test screens had been seen before, so these runs are not new unseen-screen tests; the v1 to v4.1 results stay as they were.

## What changed

Comparison (`src/core/compare.js`):
- **Side effects can't be bigger than their cause, and must point the right way.** A spacing change counted as a knock-on of a size change on the same element no matter the size; a 2px line-height change hid a 30px padding mistake and opened the gate. Now a size change explains a distance to an edge or a neighbour only if the distance shrank while things grew (or grew while they shrank), by no more than they changed plus the spacing tolerance; a centre offset can move by at most half. (Review: the first fix ignored the direction, so a 30px taller last line still "explained" 30px more padding below it.)
- **A gap explains a group's relation only on its own axis**, by the same rule: a 2px horizontal gap between tabs used to explain a 30px vertical gap above the tab row. In a flow layout it never explains the gap between the group and its neighbour, because the neighbour just moves along (review; step 1 already had this rule, and v4.1 had the same gap).
- **A container's size change is filed only under changes measured inside it, and only up to their size.** A relation used to count as inside when any one of its items was inside, so the gap above a field (which spans the field's label, input and placeholder) turned the input's own height change into a side effect. This was the tamper lab's only miss (sign-in, round 15). The size bound counts every change inside, side effects included, except the insets of centred content, which follow from the container's own size, and allows up to twice that total, because not every change inside is measured; so a button made 20px taller is no longer hidden behind a 2px line-height change of its label. A missing element inside still explains any amount.
- **Italic is compared** (Figma `style.italic` vs computed `font-style`), like weight.
- **Page background is compared** (the frame's fill vs the page's background). The root used to be skipped, so a page painted another colour scored 100%. A full-page wrapper painted with the page colour (the `#root { background }` pattern) counts as the page background, not as an extra element, unless the design has a full-frame layer of its own (review; v4.1 reported such a wrapper as an extra element).
- **Corner radii are compared as rendered.** Each corner has a horizontal and a vertical radius (CSS resolves a percentage against the width for one and the height for the other, so `50%` on a wide chip draws an oval; Figma corners are circular), and radii that don't fit are scaled down as browsers and Figma do, so `9999px` on a pill renders like half its height. Elliptical corners are reported as such. Two shapes that are both fully rounded (pills, circles) are not compared by radius, so a pill that gets taller is reported once, by its height (review).
- **Which sides carry a border** is compared (a boxed input changed to an underline used to pass).
- **Gradient fills**: a gradient box is matched as a box (its size, radius and padding are checked); a gradient on one side only is reported. Gradient stops are not compared. (`src/core/structure.js` no longer drops a gradient box as unpainted; before, a button with a gradient was reported as missing.)
- **Extra elements keep a stable identity**: their text, or tag and size, in both the signature and the approval, so an approval survives an unrelated element being inserted earlier. Identical extras are numbered in page order, so accepting one doesn't accept its duplicates (review).
- **No negative padding in fixes.** When an inset is too big but the container's padding is smaller than the excess, the fix says the space comes from the item's margin.
- **An empty design no longer scores 100%** when the build has content.

Design side (`src/core/normalize-figma.js`): Title Case is applied the way Chromium renders `text-transform: capitalize` (measured in `test/regressions.test.js`): a word starts after a space, hyphen, slash, bracket, period or dash, not after an apostrophe; digraphs such as ǆ take their title-case form and letters whose capital is two letters (ß, ligatures) stay as they are (the old rule capitalised after apostrophes and before non-ASCII letters: "Team'S", "üBer"); gradient fills make a box; per-side stroke weights are kept. Build side (`src/core/normalize-dom.js`): border sides, gradient flags and vertical corner radii are passed through.

Capture (`cli/capture-script.js`): `font-style: oblique` counts as italic; corner radii are recorded per axis; border sides are recorded; a CSS gradient is a box rather than an image, also when it has a border on one side only (review: it was taken for a divider line); text-transform is applied to loose text and to input values and placeholders with the same capitalize rule as above (the browser hands those back untransformed); screen-reader-only text and elements parked off the page are skipped, but only for elements that make a box (review: a `display: contents` wrapper has an empty rect and was dropped with everything inside it); a child that sets `visibility: visible` inside a hidden parent is captured.

Unchanged: the matching algorithm, which relations are measured, the colour maths, and the severities and scoring of everything not listed.

## Benchmark protocol note
From v4.2 the benchmark records planted radius changes that render identically (a radius beyond half the element) and does not count them, because no engine that compares what is on screen can or should report them (`bench/run-benchmark.mjs`). There are 6 such plants among the 381: an 8px dot's radius set to 6, 8 and 12px on inbox (in the v1 pre-registered set) and a 24px pill chip's radius set to 14, 16 and 20px on profile (the v2 fresh screen). Earlier engines compared the written value and counted them as caught. Without them, v1 is 119 of 123 (96.7%; the pre-registered headline stays 96.8%, 122 of 126) and v2 is 68 of 68 (100%).

`docs/evidence/benchmark-v4.2.txt` re-runs the full benchmark with this engine; `docs/evidence/lab-mystery-v4.2.txt` re-runs three mistakes at once; `docs/evidence/italic-check.txt` checks italic on every text element of the six screens. `test/regressions.test.js` turns each reproduced problem into a test (in real Chromium where the problem is in the page). Every one of them fails on the v4.1 code except the `display: contents` test, which guards a problem that only the first draft of v4.2 had.

## SHA-256
```
588a3e5100b25194087df76e3da766e2bb6505ff7853e996a0a2299508bb5494  src/core/color.js
45bac9a9fc5923176dde1708051865110a36839277f17a441fd2f53afc004287  src/core/compare.js
7548392541789e9f567fc29f30cf4ae95d42f90df94625189a82db5ce661f1a6  src/core/hungarian.js
9abb4cbd0c959904d5299a256917b46a97ae2dad5c90e2a3e9695bce9c1456d1  src/core/index.js
4dfd72ed8be749a08b020472e4133028e30d114244eb382e3b31cefe658fb862  src/core/normalize-dom.js
4ac4a43aad6982ab2e8916f550f10e953c50c7a12e7e21f68e5e35ddb2abe3a8  src/core/normalize-figma.js
665630da6f27df087ba782a202c481d1913bb3ec55e0dea6f0adcead2e39d4e9  src/core/relations.js
dbbc76b0e43bbe473a03bd37d71fa6dba5cf7eeb86415a89a1815a01e13fd2fa  src/core/structure.js
8d5733d6f9092dcad1ef54764aa5a3725dd4d26e8133dbbb867ab752e9426cf3  cli/capture-script.js
1f208c9bdadafb9ee5ff6e525cef6d1281d6fb0528a556fda36b2d68ce3fce07  cli/capture.mjs
```
