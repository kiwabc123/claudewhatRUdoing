// The chat panel's wording for each assistant.
import type { AgentId } from '../store';
import type { Mode } from '../chat';

export const CHAT_TEXT: Record<AgentId, {
  name: string; prompt: string; promptLabel: string; modeLabel: string; defaultMode: string;
  folder: string; copyResume: string; dropHint: string; resumeCommand: string;
}> = {
  claude: {
    name: 'Claude',
    prompt: 'Message Claude or type / for commands',
    promptLabel: 'Message to Claude',
    modeLabel: 'What Claude may do without asking',
    defaultMode: 'Skip unapproved actions',
    folder: "Pick a folder you've used Claude in, or type a path",
    copyResume: 'Copies a command that opens this chat in Claude Code in your terminal',
    dropHint: 'Drop or paste images here, then copy a label into your message so Claude looks at that image.',
    resumeCommand: 'claude --resume',
  },
  codex: {
    name: 'Codex',
    prompt: 'Message Codex or type / for commands',
    promptLabel: 'Message to Codex',
    modeLabel: 'Codex permissions',
    defaultMode: 'Read only',
    folder: 'Pick a Codex folder or type a path',
    copyResume: 'Continue this Codex chat in your terminal',
    dropHint: 'Drop or paste images here, then include their labels in your message to Codex.',
    resumeCommand: 'codex resume',
  },
};

// short labels in the mode menu, the full meaning on hover
export const MODE_HELP: Record<AgentId, Record<Mode, string>> = {
  codex: {
    default: 'Codex can inspect files. Requests needing approval are skipped.',
    acceptEdits: 'Codex can edit workspace files and run sandboxed commands.',
    auto: 'Codex uses automatic approval review with workspace write access.',
    plan: 'Codex inspects files in read-only mode and proposes a plan.',
  },
  claude: {
    default: 'Skip unapproved actions — Claude skips anything that would need your approval',
    acceptEdits: 'Allow edits: Claude may change files, but skips other actions that need approval',
    auto: 'Auto: Claude decides what is safe to run without asking',
    plan: 'Plan only: Claude looks around and proposes a plan, changing nothing',
  },
};
