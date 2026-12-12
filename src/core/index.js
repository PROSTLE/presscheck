// Press Check core engine. Dependency-free; runs in Forge functions, Node and browsers.
export { compare, DEFAULT_TOLERANCES, estimateAlignment, dice } from './compare.js';
export { normalizeFigma, pickFrameNode } from './normalize-figma.js';
export { normalizeCapture, firstFamily } from './normalize-dom.js';
export { deltaE2000, toLab, parseCss, toHex, fromFigma, colorDistance } from './color.js';
export { solveAssignment, matchWithThreshold } from './hungarian.js';
export { designRelations, measure, dropInvisible, assignParents, iou } from './structure.js';

import { compare } from './compare.js';
import { normalizeFigma } from './normalize-figma.js';
import { normalizeCapture } from './normalize-dom.js';

/** One call: Figma REST JSON + DOM capture JSON -> result. */
export function check(figmaJson, capture, options = {}) {
  const design = normalizeFigma(figmaJson, { nodeId: options.nodeId });
  const build = normalizeCapture(capture, { frameWidth: design.frame.width });
  const result = compare(design, build, options);
  result.frame = design.frame;
  return result;
}
