# Engine v3: change note (post-hoc on every screen)

Written 2026-12-12T04:45:30Z, after the v2 run.

## What changed
Found while checking the sample project's first build in the UI (not by the benchmark): Press Check told a coding agent `padding-right: 3px` for the text inside a fill-width input. That space is leftover room, not a designed value.

v3 creates a far-end padding relation (inset-bottom in vertical frames, inset-right in horizontal frames) only when the Figma frame hugs its content (`primaryAxisSizingMode: AUTO`) or places items from the end, the centre, or with space-between. The sample design generator now writes `primaryAxisSizingMode` as Figma does.

## Status
- There is no unseen screen left, so **every v3 number is post-hoc**.
- The v3 run exists only to show the change cost no detections.
- The unbiased claims remain v1 (pre-registered, checkout + inbox) and v2 (fresh held-out, profile).

## Engine v3 (SHA-256)
```
588a3e5100b25194087df76e3da766e2bb6505ff7853e996a0a2299508bb5494  src/core/color.js
449d25e51118ae2e69cc900bd589d231bc36c5635f825248c2c094895b51c317  src/core/compare.js
7548392541789e9f567fc29f30cf4ae95d42f90df94625189a82db5ce661f1a6  src/core/hungarian.js
9abb4cbd0c959904d5299a256917b46a97ae2dad5c90e2a3e9695bce9c1456d1  src/core/index.js
7e7913a4be67784f903e04813484fcdaca3f0ab6551839c8e35de520327f08d7  src/core/normalize-dom.js
c991ddc85fef88852317f984bfb697c990cd2f8a694fe1fb7abb9e4f6e8bf3aa  src/core/normalize-figma.js
665630da6f27df087ba782a202c481d1913bb3ec55e0dea6f0adcead2e39d4e9  src/core/relations.js
a6731c41c4b1b2252f6422b08d83c713758557a23e8278e5775091061cbff912  src/core/structure.js
3de9b60e035382f4fdb9f2fada355c7683f81f21223ee97f974eeb04dc2f8fa5  cli/capture-script.js
87a39c8e737ee8d94e96aecb2afe95f101294fb552e3e871eecbe38676598fdd  cli/capture.mjs
```
