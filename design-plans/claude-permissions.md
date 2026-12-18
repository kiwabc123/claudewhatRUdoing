# Clarify Claude's default permission mode

Written against commit `a0ad7a3`

## Evidence chain

In the viewer at `/?agent=claude`, viewer/index.html:293 promises “Ask first”.
viewer/js/main.js calls pickAgent and modeHelp on load and switch.
viewer/js/agent.js:49 explains that Claude skips actions requiring approval.
The mismatch affects the Claude default option and its hover text.

## Design decision

Use “Skip unapproved actions” so the label describes the outcome.

## Reuse

Keep the existing #mode option and MODE_HELP map. Follow the agent-specific
label restoration in viewer/js/agent.js pickAgent.

## Changes

1. In viewer/index.html rename the default option, preserving value="default".
2. In viewer/js/agent.js use the same label in MODE_HELP.claude.default
   and explain that actions needing approval are skipped.

## Scope

Apply to Claude across layouts. Preserve Codex “Read only”, other modes and execution policy.

## Validation

Load Claude at 375 and 1280 pixels, inspect the label and tooltip, switch to
Codex and back, and verify the selected value and restored text.
Run `git diff --check` and expect no whitespace errors.

## Stop conditions

Recheck the wording if the backend begins prompting for approval.

## Design documentation

None required.
