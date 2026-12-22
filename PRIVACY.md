# Privacy

Press Check is a Forge app. It runs on Atlassian's servers and keeps its data in Forge storage on your own Atlassian site. It has no other server, no analytics and no trackers, and it doesn't send your data to any outside service.

**What it stores**

- The design: sizes, colours, fonts and text of the Figma frame you push or load as a sample.
- The build: the same values from the page you capture, plus one screenshot of that page.
- The result: the differences, the score and the history of builds for that work item.
- When someone accepts a difference: the reason they wrote, the time, and their Atlassian account ID.
- Your settings and the secret used to check signed pushes.

**What it reads from Jira**

The work item's title, description, environment and remote links, to find the linked Figma design. It also checks your permissions, and lists project names on the setup page so an admin can pick one for the samples.

**What to be careful with**

A captured page is stored as it looks. Don't capture pages that show real customer data.

**Logs**

Forge keeps logs of errors, and I can read them to fix problems. A site admin can turn that access off in Atlassian Administration.

**Removing it**

Uninstalling the app removes its access. Atlassian then handles the stored data under its Forge data policy.

**Questions**

Harshit Aryan, harshitaryan21@gmail.com

Last updated: 22 December 2026
