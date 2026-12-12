# UI contract: what the screens get from the app

**See it without an Atlassian site:**

```bash
npm run preview
# issue panel inside a work-item page:  http://127.0.0.1:4320/jira/?issue=PC-1   (add &theme=dark for dark mode)
# admin page:                            http://127.0.0.1:4320/admin/?module=presscheck-admin
# live demo (second terminal):           node scripts/demo-agent.mjs PC-1
```

The preview runs the real service with three sample work items: PC-1 (sign-in), PC-2 (pricing) and PC-3 (settings).
- **Realtime:** sent over Server-Sent Events, in place of Forge Realtime.
- **Signed pushes:** accepted at `/__webtrigger`, with the secret in `.preview/secret.txt`, exactly like the Forge web trigger.
- **Demo agent:** `scripts/demo-agent.mjs` is a scripted stand-in for a coding agent. It reads the findings through the same tool code the MCP server uses, then pushes one signed build per fix.

## Screens

| Screen | Where | File |
|---|---|---|
| Issue panel | `jira:issuePanel` | `ui/panel/main.jsx` |
| Workflow gate dialog | Modal (`view: 'gate'`) from the panel's lock chip | `ui/sheet/gate.jsx` |
| Live (workspace) | Modal (`view: 'workspace'`) | `ui/sheet/workspace.jsx` |
| Review | Modal (`view: 'review'`, optional `deviationId`) | `ui/sheet/review.jsx` |
| Layers (Figma tree) | Modal tab | `ui/sheet/design.jsx` |
| Proof | Modal tab | `ui/sheet/proof.jsx` |
| Lab | Modal tab (`view: 'lab'`, `screen`) and admin tab | `ui/shared/lab.jsx` |
| Admin | `jira:adminPage` | `ui/admin/main.jsx` |

## Live updates

The resolvers return `channel` (`presscheck-<ISSUE-KEY>`). The UI subscribes with `realtime.subscribeGlobal(channel)`.
- **Events:** each event is `{ type, checkId, at }`, with `type` one of `check`, `agent`, `accept`, `unaccept`, `gate-open`, `gate-locked`.
- **No data in events:** an event carries no findings. The UI re-reads through the resolvers, which check permissions.
- **Fallbacks:** if realtime is unavailable, the UI polls every 15 s. It also re-reads every 60 s in any case (`ui/shared/api.js` → `useLive`).

## Resolver calls (`invoke(name, payload)` → `{ ok, data } | { ok: false, error }`)

| Call | Payload | Returns |
|---|---|---|
| `panelState` | — | `{ issueKey, hasCheck, sample, channel, check: Check + { top: [Deviation] (5), openTotal }, history: [{id, seq, createdAt, fidelity, source, blocked}] }` |
| `sheet` | `{ issueKey, checkId? }` | `{ issueKey, summary, sample, channel, check: Check + { frame, alignment, stats }, deviations: [Deviation], elements: { design, build }, matches }` |
| `history` | `{ issueKey }` | newest first: `[{ id, seq, createdAt, fidelity, source, signed, meta, hasImages, findings, open, accepted, blocked }]` (≤ 20) |
| `diff` | `{ issueKey, from?, to? }` | measured changes between two builds: `{ from, to, fromSeq, toSeq, fromFidelity, toFidelity, changes: [{ selector, label, name, kind, status, props: [{ name, before, after }] }], moved, moves, resolved, introduced }` (`name` = matched Figma layer) |
| `activity` | `{ issueKey }` | newest first: `[{ at, type, … }]` (≤ 60) |
| `image` | `{ issueKey, checkId, which: 'build' \| 'design' }` | base64 JPEG (build) / PNG (design), or null |
| `inputs` | `{ issueKey, checkId }` | `{ design, capture, tolerances, fingerprints, engine }` |
| `designTree` | `{ issueKey, checkId }` | `{ file, version, lastModified, root: Node }`, where Node is `{ id, name, type, visible, box, layout, radius, text, children }` |
| `accept` | `{ issueKey, signature, reason, scope: 'issue' \| 'always' }` | acceptance entry |
| `unaccept` | `{ issueKey, signature }` | `true` |
| `applyFixedBuild` | — (sample work items only) | new `panelState` |
| `labScreens` / `labData` | — / `{ name }` | sample list / `{ design, html, firstCss, targets, frame }` |
| `adminState`, `rotateSecret`, `saveConfig`, `loadSamples` | as before | |

## `Check`

```js
{
  id, seq,                                    // seq = build number on this work item
  createdAt, source: 'cli' | 'recheck' | 'sample-first-build' | 'sample-fixed-build',
  provenance: { signed: true, method: 'HMAC-SHA256', signedAt, nonce, receivedAt, bytes }
            | { signed: false, method: 'sample' | 'recheck', note?, basedOn?, originalSigned? },
  meta: { commit, branch, agent, note } | null,   // display only, from `presscheck push --agent/--note` and git
  design: { name, file, fileKey, nodeId, version, lastModified, fetchedAt, sample },
  build: { url, capturedAt, viewport, elements },
  fidelity, counts: { blocking, noticeable, cosmetic, accepted, consequences },
  gate: { blocked, open, severities },
  hasImages: { build, design },
  fingerprints: { design, capture, result },   // SHA-256; result = src/shared/digest.js resultCanonical
  engine: { label: 'v4', hash },               // src/generated/engine.js
  tolerances,
}
```

## `Deviation`

```js
{
  id, signature, severity, status: 'open' | 'accepted' | 'consequence', acceptance,
  kind, property, message, expected, actual, delta, unit, fix, token,
  selector, figmaNode, figmaName, figmaPath, designId, buildId,
  relation: { type, frame, items, justify } | null,
  consequenceOf: signature | null,
  boxes: { design: Box | Box[], build: Box | Box[] }   // frame px; build boxes shifted by the alignment
}
```

Build boxes are aligned to the design. To draw them on the build screenshot, add `check.alignment` back (`ui/shared/measure.js` → `toNative`).

A redline is drawn only when the length of its segment equals the engine's value to within 0.6 px (`redlines`, `arithmetic`). That way the picture cannot disagree with the finding.
