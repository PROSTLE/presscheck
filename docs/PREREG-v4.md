# Engine v4: change note (post-hoc on every screen)

Written 2026-12-12, after the v3 run. Only `src/core/compare.js` changed (root-cause marking, `markConsequences`);
detection and measurement are untouched, so every v4 number is post-hoc and the run exists to show nothing was lost.

## Why
The tamper lab plants three mistakes at once in the live sample page. With several mistakes together, v3 sometimes
labelled a real mistake as a knock-on of an unrelated one on the same element, so it dropped out of the root
causes (it was still reported, under "knock-on effects"). In 36 lab rounds (108 planted mistakes) on v3 that
happened 4 times; the sample first builds showed it too ("Top padding of Card" filed under the title's font weight).

## What changed (markConsequences)
1. A start edge (top or left padding / alignment in a start-packed frame) no longer counts as moved when the
   element itself changes size: the element grows from that edge.
2. A size change only explains relations on its own axis (a taller box does not move anything sideways).
3. A missing element explains a relation only if it formed the edge the relation measures.
4. Insets of content centred in a frame (a button label) follow the frame's own size, not the other way round.
5. Only spacing between a group's members can explain the group's position (not an item-to-edge alignment).
6. The same offset on several items of one frame is one cause: the first is reported, the rest point to it.
7. A container's size change prefers the most direct cause: missing element, then spacing, then size, wrap, type.

## Harness
`bench/run-benchmark.mjs` gained a "v4" run label (label text only; measurement unchanged).

## Engine v4 (SHA-256)
```
588a3e5100b25194087df76e3da766e2bb6505ff7853e996a0a2299508bb5494  src/core/color.js
467df54a8d8a95f96c5402c2dd62ba4921d8d193ccaa13745207aaad560e06a8  src/core/compare.js
7548392541789e9f567fc29f30cf4ae95d42f90df94625189a82db5ce661f1a6  src/core/hungarian.js
9abb4cbd0c959904d5299a256917b46a97ae2dad5c90e2a3e9695bce9c1456d1  src/core/index.js
7e7913a4be67784f903e04813484fcdaca3f0ab6551839c8e35de520327f08d7  src/core/normalize-dom.js
c991ddc85fef88852317f984bfb697c990cd2f8a694fe1fb7abb9e4f6e8bf3aa  src/core/normalize-figma.js
665630da6f27df087ba782a202c481d1913bb3ec55e0dea6f0adcead2e39d4e9  src/core/relations.js
a6731c41c4b1b2252f6422b08d83c713758557a23e8278e5775091061cbff912  src/core/structure.js
3de9b60e035382f4fdb9f2fada355c7683f81f21223ee97f974eeb04dc2f8fa5  cli/capture-script.js
87a39c8e737ee8d94e96aecb2afe95f101294fb552e3e871eecbe38676598fdd  cli/capture.mjs
```
