// Loaded inside the tamper lab's same-origin frame, so the capture script measures that page (its own
// window and document), exactly as Playwright runs it in the CLI.
import { captureInPage } from '../../cli/capture-script.js';

window.__pcCapture = captureInPage;
