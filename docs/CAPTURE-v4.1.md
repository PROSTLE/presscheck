# Capture changes in v4.1

This change note records a post-hoc revision. All six test screens have already been seen. The benchmark results for previous versions remain historical.

Filled password inputs no longer contribute text. Regular fields, page content and URLs can still contain private information. Only capture approved test data. Screens taller than the viewport now use full-page capture for the requested clip. Comparison logic is unchanged.

## SHA-256
```
588a3e5100b25194087df76e3da766e2bb6505ff7853e996a0a2299508bb5494  src/core/color.js
467df54a8d8a95f96c5402c2dd62ba4921d8d193ccaa13745207aaad560e06a8  src/core/compare.js
7548392541789e9f567fc29f30cf4ae95d42f90df94625189a82db5ce661f1a6  src/core/hungarian.js
9abb4cbd0c959904d5299a256917b46a97ae2dad5c90e2a3e9695bce9c1456d1  src/core/index.js
7e7913a4be67784f903e04813484fcdaca3f0ab6551839c8e35de520327f08d7  src/core/normalize-dom.js
c991ddc85fef88852317f984bfb697c990cd2f8a694fe1fb7abb9e4f6e8bf3aa  src/core/normalize-figma.js
665630da6f27df087ba782a202c481d1913bb3ec55e0dea6f0adcead2e39d4e9  src/core/relations.js
a6731c41c4b1b2252f6422b08d83c713758557a23e8278e5775091061cbff912  src/core/structure.js
96f52107ac32fa4f5c2abccd41ad1dc6b85d4727a5d6862de53d7cbdfef38276  cli/capture-script.js
1f208c9bdadafb9ee5ff6e525cef6d1281d6fb0528a556fda36b2d68ce3fce07  cli/capture.mjs
```
