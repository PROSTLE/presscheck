# Detailed results

The README has the short version. This page keeps the full tables and notes from every benchmark run.

## Measured results (evidence in `docs/evidence/`)

Five deviation families are injected at three sizes each into real Chromium renders: spacing, typography, colour, size/radius, and missing/changed content. Each run is compared with pixel diff.

| Run | Screens | Cases | Detected | Exact value reported | False findings per case | Findings on clean builds | Pixel diff vs design image | Pixel diff vs approved build |
|---|---|---|---|---|---|---|---|---|
| **v1, pre-registered** (`benchmark-v1-preregistered.txt`) | held-out: checkout, inbox | 126 | **96.8%** [92–99%] | 95.2% | 0.06 | 0 and 2 | 57.1% | 83.3% |
| **v2, fresh held-out** (`benchmark-v2.txt`) | profile, written after the v2 freeze | 71 | **100%** [95–100%] | 97.2% | 0.00 | 0 | 23.9% | 78.9% |
| v3 re-run, post-hoc on all six screens (`benchmark-v3.txt`) | all (none unseen) | 381 | 100% | 99.5% | 0.003 | 0 on all six | 38.6% | 83.7% |
| v4, post-hoc on all six screens (`benchmark-v4.txt`) | all (none unseen) | 381 | 100% | 99.5% | 0.003 | 0 on all six | 38.6% | 83.7% |
| **v4.2 (current engine)**, post-hoc on all six screens (`benchmark-v4.2.txt`) | all (none unseen) | 375 counted, 6 listed as invisible | 100% | 99.5% | 0.003 | 0 on all six | 38.4% | 85.1% |
| **v4.2 on layouts measured by Figma**, post-hoc, same six screens (`benchmark-figma-real.txt`) | all (none unseen) | 375 counted, 6 listed as invisible | 99.7% (374) | 99.2% | 0.003 | 0 on all six | same images | same images |

**Planted changes that can't be seen.** Six of the 381 planted changes draw exactly like the design: a corner radius bigger than half the element is scaled down to half by CSS (and by Figma), so an 8px dot with a 6, 8 or 12px radius (inbox, in the v1 pre-registered set) and a 24px pill with a 14, 16 or 20px radius (profile, the v2 fresh screen) look unchanged. Engines up to v4.1 compared the written value and counted them as caught. v4.2 compares the rendered radius, so the benchmark lists them and leaves them out of the counts. Without them, v1 is 119 of 123 (96.7%; the pre-registered headline stays 96.8%) and v2 is 68 of 68.

**Layouts measured by Figma (`bench/figma-real/`).** Until 22 Dec every sample design came from our own model of auto layout. The six screens were then rebuilt as native frames in Figma, Figma's own positions and text widths were read back, and the same mistakes were planted. The first run on the matching builds was not clean: four false spacing findings of 1.0 to 1.5px, because Figma and Chromium draw the same words at slightly different widths (up to 2.3px here), and one border was lost. Both are fixed (`docs/CHANGE-v4.2.md`), and all matching builds are now clean, including a seventh screen with a component instance, a group, a gradient and Title Case. The one planted mistake that is missed makes two gaps on the profile screen about 1px narrower, which is the size of the tolerance. These are our own samples and the data was read through the Plugin API, so this is not a test on another designer's file or on a live REST response.

**Several mistakes at once (tamper lab, `docs/evidence/lab-mystery.txt`):** 60 seeded rounds, each planting three mistakes from the benchmark's list into the live page in the browser. Engine v4 caught **179 of 180** as root causes (99.4%). The benchmark plants one mistake at a time, so this is a harder test, but it is post-hoc: it ran on the development screens after engine v4 was written to fix what the lab found. That is why engine v4 exists: v3 sometimes filed a real mistake as a knock-on of another one on the same element (`docs/PREREG-v4.md`). The one v4 miss (sign-in, round 15) was an input's height change filed as a side effect of the gap above its field; v4.2 fixes that rule, and the same seeded rounds now give **180 of 180** (`docs/evidence/lab-mystery-v4.2.txt`). That too is post-hoc. On the evening of 22 Dec we found that the lab's scoring was too generous: with several mistakes planted, one finding could be counted for two of them. It now counts each finding once. The same rounds still give 180 of 180, and 300 rounds give **900 of 900** (`docs/evidence/lab-mystery-v4.2-100-rounds.txt`). The v4 run above used the old scoring and was not repeated.

- Every v1 miss and false finding is listed in the evidence file with the exact planted change. The v2 engine fixed four failure modes; `docs/PREREG-v2.md` lists them.
- Pixel diff can't say *what* changed or by how much. It also misses most colour changes: **38.9%** of colour shifts flagged against an approved build in v1, versus 100% for Press Check.
- Core maths is cross-checked against independent libraries (`npm run crosscheck`):
  - CIEDE2000 matches colour-science to 6×10⁻¹⁴ on 2,000 pairs when both start from the same Lab values (from sRGB the gap is up to 1.6×10⁻², from a white-point difference; see `crosscheck.txt`), plus the Sharma et al. reference pairs;
  - the assignment solver matches scipy on 300 matrices and brute force on 300 random cases.
  - output saved in `docs/evidence/crosscheck.txt`.
- Spacing fix suggestions (`docs/evidence/fix-suggestions.txt`, `node bench/fix-suggestions.mjs`): each suggested rule is applied to the real sample page and re-measured. The rule the review used to show (the value on the first child of the second item) fixed **0 of 8** spacing findings on the three samples. The current suggestion, the second item's own container or else the parent's gap, fixes **7 of 8**; the eighth is a knock-on of the card padding mistake and goes away when that is fixed.
- 117 automated tests (`npm test`): unit, property, service, live-view, manifest-schema, browser tests of the UI flows (live update, accept and undo, gate, in-browser re-run, tamper lab), and the regression tests for the 22 Dec bug hunt and the second review of its fixes (`test/regressions.test.js`, real Chromium where the problem is in the page, and `test/forge.test.js`).
- Italic (new in v4.2) on every text element of the six screens: **110 of 110** reported as a root font-style finding on that element (`docs/evidence/italic-check.txt`, `node bench/italic-check.mjs`).
- Spacing fix suggestions re-measured with engine v4.2: same result, 7 of 8 (`docs/evidence/fix-suggestions.txt`).

**Honest limits:**
- The sample designs are Figma-REST-format snapshots generated by our own auto-layout model. The same screens laid out by Figma itself are tested separately (above); no other designer's file has been tested, and no live REST response (see `docs/VERIFIED.md`).
- All runs use Chromium.
- Text with mixed inline styles in one block is compared as one text.

