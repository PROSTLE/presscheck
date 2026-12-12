# Press Check benchmark: pre-registration v2 (after the v1 run)

Written **2026-12-11 20:31 UTC**, after the pre-registered v1 run (`docs/evidence/benchmark-v1-preregistered.txt`) and before any run of engine v2 on the benchmark.

## Why v2 exists
The v1 run found four failure modes on held-out screens:
1. A divider drawn as a CSS border did not match a Figma rectangle (inbox clean findings).
2. A thin bar that grew a lot became unmatchable (inbox `.tab .bar` height +10).
3. A gap change was marked as a consequence of the width it caused (checkout `.pair` column-gap).
4. In absolute (non-auto-layout) frames, items were related to an overlapping neighbour rather than the one before them in flow (settings Panel→Actions false findings).

Four engine changes address them:
- IoU on boxes grown by 2 px, and a smaller penalty for divider/rectangle mismatches.
- Thin filled rectangles in Figma are treated as dividers.
- Gap relations are never consequences of size changes, except in space-between frames.
- In absolute frames, an item is related to the nearest item above.

## Honesty rules for v2
- The five v1 screens have now been seen, so **v2 results on them are post-hoc** and reported as such.
- One **new held-out screen, `profile`**, is written after this file. Its spec, HTML and targets are hashed below before engine v2 is run on it. It is the only unbiased test of v2.
- Protocol, sizes, scoring and baselines are unchanged from `docs/PREREG.md` sections 4–7.

## Frozen engine v2 (SHA-256)
```
588a3e5100b25194087df76e3da766e2bb6505ff7853e996a0a2299508bb5494  src/core/color.js
449d25e51118ae2e69cc900bd589d231bc36c5635f825248c2c094895b51c317  src/core/compare.js
7548392541789e9f567fc29f30cf4ae95d42f90df94625189a82db5ce661f1a6  src/core/hungarian.js
9abb4cbd0c959904d5299a256917b46a97ae2dad5c90e2a3e9695bce9c1456d1  src/core/index.js
7e7913a4be67784f903e04813484fcdaca3f0ab6551839c8e35de520327f08d7  src/core/normalize-dom.js
a33c452ba05dafc814c324328b55c977db847093dd0c80c9bfd24fa688b582c9  src/core/normalize-figma.js
334924fbd3da7b736161ba88c2e0536480cd1b4b5ea91a018f82196c945744bc  src/core/relations.js
a6731c41c4b1b2252f6422b08d83c713758557a23e8278e5775091061cbff912  src/core/structure.js
3de9b60e035382f4fdb9f2fada355c7683f81f21223ee97f974eeb04dc2f8fa5  cli/capture-script.js
87a39c8e737ee8d94e96aecb2afe95f101294fb552e3e871eecbe38676598fdd  cli/capture.mjs
```
  65ce6e536b3c03a97ff6ca35bd1c60092882e44424d73d747c619777e76968ec  bench/screens/profile.html
  017fbcb6e0f20bbb3d86c695c975e093d617c219ffd26a59cd5d0719de7173fb  bench/screens/profile.targets.json
  c35961cb5f620291da5f92fc8aafa74e15c9790aa083db9eb3a19b9bbc72cf33  bench/screens/specs-heldout.mjs

## Fresh held-out screen files (hashed before any v2 run)
The three hashes directly above (bench/screens/profile.html, profile.targets.json, specs-heldout.mjs) were recorded at 2026-12-11T20:32:08Z.
