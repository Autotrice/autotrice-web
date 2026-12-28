@AGENTS.md

## Claude Code only
- `.claude/settings.json` pre-allows `scripts/claude/check.sh`, read-only git and `gh issue|pr view`, and denies
  reads of the "Don't read" paths above. Keep that deny list and the AGENTS.md list in step.
- `.claude/agents/instructions-curator.md` is a comment-cleanup pass over `.github/instructions/`. Run it only
  when the user asks for it.
