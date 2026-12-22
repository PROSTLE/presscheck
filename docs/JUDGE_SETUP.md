# Try Press Check in two minutes (no Figma, no CLI)

1. Install the app with the installation link on the Devpost page. Choose your Jira site.
2. Open **Jira settings → Apps → Press Check**, pick any project and click **Load sample project**. This creates three work items (sign-in, pricing, settings). Each has a first build that differs from its design.
3. Open one of them. The **Press Check** panel shows the match score, the top differences with their size and design token, and whether the build is ready for Done. It says **Not ready for Done** until the validator in step 7 has run once in the project; after that it says **Done locked**.
4. Click **Review**:
   - keys 1–3 switch side by side / overlay / boxes, F toggles zoom, J and K step through findings;
   - each finding shows redlines on the design and the build, the Figma and build values, and the CSS fix; **Measurement** opens the arithmetic (e.g. `Build 304 − 288 = 16px`);
   - press A to accept one with a reason.
5. **Lab** tab (or **Try to break it** in the panel): the sample page is rendered live in your browser. Click any element and change it, or click **Plant 3 mistakes**, look at what Press Check found, then **Reveal**.
6. **Proof** tab: **Run it here** re-runs the engine in your browser on the stored inputs and shows the identical fingerprint; below are the benchmark and the cross-checks.
7. To try the gate, add the **Press Check design gate** validator to the transition into Done (project settings → Workflows → the transition → Validators → Add). Then try to move a sample work item to Done: Jira shows Press Check's message (which differences are open) and the move is refused. Work items that link a Figma design but have no Press Check result are refused too; **Jira settings → Apps → Press Check → Rules** changes that.
8. Open **Live workspace** and click **Apply fixed build**. This stands in for the coding agent's push. The new build slides into the stream with a before/after swipe and the CSS changes measured between the two captures; the score goes to 100% and Done unlocks. (A real push from the CLI or an agent appears the same way, without reloading.)
9. Rovo: open Rovo chat, pick the **Press Check** agent and ask "What's off on <one of the sample work items, e.g. PC-1>?".
10. MCP: once a site admin enables the app's MCP tools, an external coding agent can call `list-deviations`, `get-design-spec` and `get-recheck-command`.

## With your own design and build
The CLI runs straight from GitHub (it is not on npm). Node 20+; it uses Playwright's Chromium, or your installed Google Chrome if that isn't downloaded.
```bash
FIGMA_TOKEN=... npx github:PROSTLE/presscheck figma <fileKey> <nodeId> --out design.json --png design.png
npx github:PROSTLE/presscheck capture https://preview.example.com/page --width <frame width> --out capture.json --shot build.jpg
npx github:PROSTLE/presscheck check --design design.json --build capture.json          # local report
PRESSCHECK_WEBTRIGGER_URL=... PRESSCHECK_SECRET=... \
  npx github:PROSTLE/presscheck push --issue <KEY-1> --design design.json --build capture.json --shot build.jpg --png design.png
```
The web trigger URL and secret are on the admin page. From a clone of the repo, `npm ci` and then `node cli/presscheck.mjs <command>` works the same way.
