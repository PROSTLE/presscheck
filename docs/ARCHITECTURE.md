# How Press Check works

```
 CI / laptop                          Atlassian (Forge, Runs-on-Atlassian eligible)
 ──────────────                       ────────────────────────────────────────────────
 presscheck figma  ─► design.json     webtrigger (static responses, HMAC + nonce)
 presscheck capture ─► capture.json ─►  └► service.runCheck ─► core engine ─► KVS (chunked)
 presscheck push  (signed)                  │
                                            ├─ jira:issuePanel   fidelity, gate, top 3, actions
 coding agent ◄── rovo:mcp tools ◄──────────┤─ press sheet modal side-by-side / overlay / difference / boxes
 (Claude Code, Cursor, …)                   ├─ jira:workflowValidator  blocks Done while blocking diffs are open
                                            ├─ rovo:agent + 4 actions  "what's off on PC-12?"
                                            └─ jira:adminPage    secret, tolerances, sample project
```

## The engine (`src/core`, no dependencies)

1. **Normalise the design** (`normalize-figma.js`). The input is a Figma REST frame. The output is:
   - text elements: font, line-height, colour, alignment, whether the width hugs the text;
   - painted boxes: fill, stroke, radius, auto-layout padding and gap;
   - graphics (vectors, images);
   - dividers;
   - the **layout tree**, including unpainted auto-layout frames.
2. **Normalise the build** (`normalize-dom.js`, from `cli/capture-script.js`).
   - Every visible text block is recorded by its glyph extent and its line box. The line box is computed the way Chrome does it: floor(half-leading) above the glyph box, measured in `docs/evidence/line-box-probe.txt`.
   - Painted boxes, borders used as dividers, inputs (value or placeholder) and graphics are recorded too.
   - The capture also reads the page's `:root` CSS custom properties (design tokens).
3. **Drop what nobody can see** (`structure.js`): boxes painted the same colour as what is behind them.
4. **Align.** Texts that occur exactly once on each side give the median offset.
5. **Match**, per kind, with the Hungarian algorithm (`hungarian.js`, checked against brute force and scipy).
   - Texts: text similarity + anchor distance.
   - Boxes and graphics: IoU on slightly grown boxes, centre distance, area ratio and fill colour.
   - Pairs above a cost threshold stay unmatched, and are reported as missing or extra.
6. **Diff properties.** Text content, font family/size/weight, line-height, letter-spacing, colour (CIEDE2000, checked against colour-science), size, background, radius, border, line count.
7. **Measure spacing as relations** (`relations.js`), derived from the Figma layout tree:
   - gaps between consecutive items;
   - insets from painted frames;
   - cross-axis alignment;
   - for absolutely placed frames, the gap to the nearest item above.

   An unpainted frame becomes a *group* measured as the union of its matched children, so the build doesn't need the same DOM structure. Spacing is never compared as absolute positions, so one wrong margin is one finding, not a cascade.
8. **Explain.** Knock-on effects are marked `consequenceOf` and don't count:
   - a container that grew because of padding inside it;
   - a relation that moved because an element in it changed size;
   - a group that moved because of a gap inside it;
   - anything caused by a missing element.
9. **Score.**
   - Fidelity = 1 − (severity-weighted root-cause findings ÷ number of design elements and relations).
   - Severities: blocking 1, noticeable 0.5, cosmetic 0.2.
   - Each finding carries a fix (CSS, with the matching token from the right token family when there is one) and a stable signature for the accept ledger.

## The Forge app (`src/index.js` → `src/forge/service.js`)

- `service.js` holds all app logic and takes its storage and Jira client as arguments, so `test/forge.test.js` runs it for real against an in-memory KVS and a fake Jira.
- **Storage:** KVS, with values over 200 KB split into chunks (results, inputs, images). It keeps the last 20 checks per work item; older data is deleted.
- **Web trigger:**
  - HMAC-SHA256 over `timestamp.nonce.body`;
  - a 5-minute clock window;
  - the nonce claimed atomically with `keyPolicy: FAIL_IF_EXISTS` and a 15-minute TTL;
  - static responses only (Runs on Atlassian eligible).
- **Permissions:** every resolver checks the signed-in user's access to the work item (`asUser`) before reading app storage. Editing actions need `EDIT_ISSUES`; admin actions need `ADMINISTER` and the admin module.
- **Rovo actions** take the work item from `context` when present, never from model-written identity. Accepting a deviation is an `UPDATE` action, so Rovo asks the person to confirm.

## Live views and proof (added with the UI)
- **Realtime:** every stored check, agent tool call, acceptance and gate change appends to `activity:<KEY>` and publishes `{type, checkId, at}` on `presscheck-<KEY>` (`publishGlobal`; a web trigger has no UI context). The UI re-reads through permission-checked resolvers and falls back to polling (`ui/shared/api.js`).
- **Build history:** each work item keeps its last 20 checks with a build number, provenance (HMAC details, or sample/re-check) and display metadata (`--agent`, `--note`, git commit/branch).
- **Measured changes:** `src/forge/builddiff.js` compares two captures element by element (kind + selector) and reports CSS-like property changes, added/removed elements and moves.
- **Fingerprints:** SHA-256 of the design snapshot, the capture and a canonical result text (`src/shared/digest.js`), plus the engine hash (`src/generated/engine.js`, from `scripts/gen-engine.mjs`). The same code runs in the browser for "Run it here".
- **Tamper lab:** the sample HTML is rendered in a same-origin `srcdoc` frame. `capture-runner.js` (the CLI's capture script, unchanged) runs inside it, and `check()` runs in the page. Mistakes come from the benchmark's own target lists and are judged by its rules (`ui/shared/sabotage.js`).
