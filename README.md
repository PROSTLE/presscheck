<p align="center">
  <img src="docs/images/cover.png" width="640" alt="Press Check. Almost right isn't done. A 24px gap in Figma next to a 16px gap in the build, and Done is locked.">
</p>

<h1 align="center">Press Check</h1>

<p align="center">
  <b>Design review for agent-built UI, right inside Jira.</b><br>
  <a href="https://youtu.be/nuAj_sECrRA">Watch the 3 minute demo</a> &nbsp;|&nbsp;
  <a href="INSTALL.md">Install it on your Jira</a> &nbsp;|&nbsp;
  <a href="docs/DETAILS.md">How it works, in detail</a>
</p>

## The problem

Ask a coding agent to build a screen from Figma and you get something that looks right in a few minutes. Then you look closer. The title is a bit too bold. A gap is 16px and the designer drew 24. One grey is slightly off, and a divider is missing.

No test fails, so it ships. A week later someone opens a ticket that says "spacing feels off", and nobody knows what to do with it.

Printers solved this long ago. Before a big run, the designer stands at the press and checks the first sheet against the approved proof. That's called a **press check**. This app does the same for a screen, on the Jira work item where the team decides it's done.

## What it does

```mermaid
flowchart LR
    A["Agent or person<br/>builds the screen"] --> B["Press Check<br/>measures it against Figma"]
    B --> C{"Does it<br/>match?"}
    C -->|yes| D["Move to Done"]
    C -->|no| E["Jira refuses.<br/>Shows what's off<br/>and the CSS fix"]
    E -->|fix and push again| A
    E -->|or accept it,<br/>with a reason| D
```

You get a score, a list of what's off, and a fix you can paste. Until each difference is fixed or accepted by a person, the work item can't move to Done.

<img src="docs/screenshots/jira-panel.jpg" alt="A Jira work item with the Press Check panel: 77% match, Done locked, and the first four differences with the Figma value and the built value">

## See it in Jira

<table>
<tr>
<td width="50%"><img src="docs/screenshots/jira-refuses-done.jpg" alt="Jira: We couldn't move your work item. 12 blocking design differences still open."><br><b>Jira says no.</b> The rule lives in the workflow, so it stops a person and an AI agent the same way.</td>
<td width="50%"><img src="docs/screenshots/jira-review.jpg" alt="The review screen: Figma and build side by side, 24px against 16px, and the CSS fix"><br><b>Review.</b> Both screens side by side, the two values, and the CSS to copy.</td>
</tr>
<tr>
<td><img src="docs/screenshots/jira-rovo.jpg" alt="Rovo chat listing the 12 differences with values, fixes and selectors"><br><b>Ask Rovo.</b> The agent answers from the same measurements as the panel.</td>
<td><img src="docs/screenshots/jira-rovo-accept.jpg" alt="Rovo shows a Please review card before accepting a difference"><br><b>A person signs off.</b> Rovo can't accept a difference until someone confirms it, with a reason.</td>
</tr>
<tr>
<td><img src="docs/screenshots/jira-live.jpg" alt="The Live view: build 2 arrived, from 77% to 100%"><br><b>Live.</b> Push a fix and the new build shows up on the open work item.</td>
<td><img src="docs/screenshots/jira-lab.jpg" alt="The Lab: three planted mistakes, three caught"><br><b>Try to break it.</b> Hide three random mistakes in a live page and see if it finds them.</td>
</tr>
</table>

<sub>All taken on a real Jira Cloud site on 22 December 2026, with the app's sample work items.</sub>

## Four words you'll meet

<img src="docs/images/terms.png" alt="Gap: the space between two things. Side effect: one wrong padding pushes everything below it. Colour difference: two close greys, scored with CIEDE2000. Gate: a rule in the Jira workflow that refuses the move to Done.">

## How it measures

There's no AI guessing from screenshots. It compares numbers.

```mermaid
flowchart LR
    F["Figma layers<br/>sizes, gaps, colours, fonts"] --> M["Pair up<br/>the same elements"]
    W["The built page<br/>opened in Chromium"] --> M
    M --> C["Compare<br/>each value"]
    C --> R["Find the cause<br/>and drop the side effects"]
    R --> O["Findings<br/>with a CSS fix"]
```

If your project has a design token for the right value, the fix uses it: `margin-top: var(--ds-space-300)`, not a loose `24px`.

## Does it work?

I planted mistakes in screens the engine had never seen and counted how many it found.

<img src="docs/images/results.png" alt="Bar chart. First blind test, 126 mistakes: Press Check 96.8%, pixel comparison 57.1%. Second blind test, 71 mistakes: Press Check 100%, pixel comparison 23.9%.">

Every miss is listed in [`docs/evidence`](docs/evidence), and you can run the whole benchmark yourself.

**What isn't proven yet.** I made the test screens, so it still needs another designer's file. I've only measured in Chromium, and I've run it on two Jira sites of my own, not with a team. An outside coding agent reading the findings over MCP hasn't been tried on a real site. The full list is in [`docs/VERIFIED.md`](docs/VERIFIED.md).

## Try it

**On Jira, in two clicks.** [Install the app](INSTALL.md), open **Jira settings, Apps, Press Check**, and click **Load sample project**. You don't need Figma or a command line. The [step by step guide](docs/JUDGE_SETUP.md) takes about five minutes.

**On your computer, without Jira:**

```bash
npm ci
npx playwright install chromium
npm run preview        # open http://127.0.0.1:4320/jira/?issue=PC-1
npm run verify         # builds the app and runs the tests
npm run bench          # the full benchmark, about 6 to 7 minutes
```

## Under the hood

It's one Forge app with no servers of its own, and it asks for no access to outside websites.

| Forge piece | What it does here |
|---|---|
| `jira:issuePanel` | The score, the findings and the review screen |
| `jira:workflowValidator` | The gate in front of Done |
| `rovo:agent` and actions | Answers questions, and accepts a difference once a person confirms |
| `rovo:mcp` | Lets outside coding agents read the findings, never accept them |
| Web trigger, Storage, Realtime | Signed pushes from your build, history, and live updates |

The code map, all results and the design choices are in [`docs/DETAILS.md`](docs/DETAILS.md).

## Licence

MIT. See also the [privacy page](PRIVACY.md). The Inter font is under the SIL Open Font Licence. Press Check is an independent project and isn't affiliated with Figma or Atlassian.

<sub>Built for Codegeist 2026 by Harshit Aryan (<a href="https://github.com/PROSTLE">@PROSTLE</a>), with Claude Code as a coding assistant and reviewer.</sub>
