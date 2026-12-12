# What's left (needs you)

Codegeist deadline: **22 Dec 2026, 12:00 PM PT = 23 Dec, 01:30 IST**. Aim to submit by 20 Dec.

## 1. Run it on your machine (≈15 min)
```powershell
cd "C:\Lang\hackathon plans december\02-codegeist\presscheck"
npm ci
npx playwright install chromium
npm run verify          # expect: UI built, all tests pass, no-fakes clean
npm run preview         # open http://127.0.0.1:4320/jira/?issue=PC-1
node scripts/demo-agent.mjs PC-1   # second terminal: builds stream into the live workspace
```

## 2. Forge (only you can log in)
1. `npm i -g @forge/cli`, then `forge login` (API token from id.atlassian.com).
2. `forge register presscheck` writes the real `app.id` into `manifest.yml` (replacing the placeholder).
3. Fix anything `forge lint` reports. The manifest already passes Atlassian's JSON schema locally.
4. `forge deploy`, then `forge install` on a free Jira Cloud developer site (go.atlassian.com/cloud-dev).
5. Things to confirm on first deploy (listed in `docs/VERIFIED.md`):
   - `"type": "module"` works with the bundler;
   - the web trigger event shape (`event.body`, `event.headers` lower-case arrays);
   - the Modal `resource: sheet` opens, at sizes `max` (sheet) and `large` (gate);
   - Forge Realtime: open the live workspace, push a build, and see it appear without reloading. If it doesn't, the UI polls every 15 s by itself;
   - the tamper lab renders inside Forge's content security policy (srcdoc frame, `content.styles: unsafe-inline`);
   - the workflow validator shows the message;
   - the Rovo agent appears.
6. Add the validator to a workflow transition → Done (Jira admin → Workflows).
7. Admin page → **Generate secret**. Click **Load sample project** and walk through PC-1.

## 3. Real Figma check (strongly recommended before the video)
- Make 2–3 small frames in Figma with auto layout. Build them in HTML (or have an agent do it). Then:
  ```bash
  FIGMA_TOKEN=... node cli/presscheck.mjs figma --file <key> --node <id> > design.json
  node cli/presscheck.mjs capture --url http://localhost:3000 > capture.json
  node cli/presscheck.mjs check design.json capture.json
  ```
- Any false findings on real files are the most important thing to fix. Send them to me with the two JSON files.

## 4. UI: built from your reference screenshots
- Done: panel, gate dialog, live workspace, review (side by side / overlay / anatomy), design tree, proof, tamper lab, admin, the ruler-and-check logo, and light and dark themes.
- Your call: wording, colours and anything you'd like moved. `docs/UI_CONTRACT.md` lists every field and event; the preview reloads with real data after `npm run build:ui`.
- Known rough edges: the design tree doesn't scroll to the selected layer; long Figma layer names truncate in the side list.

## 5. Agent loop (video climax)
- Enable the app's MCP server in Rovo settings. Connect Claude Code or Cursor to Atlassian's MCP endpoint.
- Record: agent builds the screen → Press Check blocks Done → agent calls `getDesignSpec` / `listDeviations`, fixes the CSS, re-runs `presscheck push` → validator passes.
- Until the real agent loop is recorded, `scripts/demo-agent.mjs` shows the same live flow locally. It is a scripted stand-in; say so in the video if you use it.

## 6. Submission
- [ ] `git init`, first commit as **prostle**, push to github.com/PROSTLE/presscheck (public; MIT is already set).
- [ ] Marketplace (Best Marketplace bonus): partner profile, then a free listing. Allow review time.
- [ ] Check the name "Press Check" is free on the Marketplace.
- [ ] Video under 5 minutes, in your own voice: one story (agent-built screen → blocked → fixed in front of the judge), then the numbers card (96.8% pre-registered held-out vs 57.1% pixel diff).
- [ ] Devpost text: copy the honest limits from README → "Honest limits".
- [ ] Judge site + install link + `docs/JUDGE_SETUP.md`.

## Optional if time allows
- Vision-LLM baseline (needs an API key), to answer "why not just ask GPT/Claude to compare screenshots".
- Firefox/WebKit capture.
- Mixed inline text styles.
