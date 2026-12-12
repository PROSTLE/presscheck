/** The hand-off prompt for a coding agent (Claude Code, Cursor, Rovo). Names Press Check's real tools. */
export function agentPrompt(issueKey) {
  return [
    `Fix the design differences Press Check found on ${issueKey}.`,
    'Use the Press Check tools: list-deviations (the open findings with CSS fixes), get-design-spec (exact Figma values for one finding) and get-recheck-command (how to push the corrected build).',
    'Change the CSS, re-capture the page and push it. Press Check re-measures every push and unlocks Done when nothing blocking is left.',
  ].join('\n');
}
