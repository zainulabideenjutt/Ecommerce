# GEMINI.md

This workspace is shared between **Claude Code** and **Antigravity**. `CLAUDE.md` is the canonical rulebook for both agents — included live below so rules never drift.

@[CLAUDE.md](CLAUDE.md)

---

## Antigravity Notes (Coexisting with Claude Code)

- **Do not edit Claude's setup:** Leave `CLAUDE.md`, `.claude/*`, and `skills-lock.json` untouched unless the user explicitly asks. If `CLAUDE.md` was not expanded above, read `CLAUDE.md` first before making any changes.
- **Check live project state before starting a task:** Because Claude Code and Antigravity alternate sessions on this repo, orient yourself from ground truth rather than assuming prior state:
  1. Run `git status -s` and `git log -n 8 --oneline` to see the last committed phase and any in-progress uncommitted work.
  2. Check the `Status` / `Roadmap` section of `README.md` and the active phase entry in `docs/PHASES.md`.
  3. Only read the other docs (`E-commerce Website — Functional Requirements (Pakistan).md`, `docs/PLAN.md`, `docs/FRONTEND.md`, `docs/TESTING.md`) when the task needs them.
- **Project skills:** `.agents/skills/` provides `agent-browser` and `frontend-design`, and `.agents/skills.json` exposes `design` and `ui-styling` from `.claude/skills/` without duplicating them. Follow the precedence in `docs/FRONTEND.md`: `CLAUDE.md` → `frontend-design` → `ui-styling` → `design`.
- **Browser checks:** For per-phase UI gates, follow `docs/TESTING.md` using the `agent-browser` CLI skill and save screenshots to `test-results/agent-browser/phase-NN/`.
- **Commits & dev server:** Never commit without user approval (end each phase with the `docs/PHASES.md` report first), and never stop or restart the user's dev server on `:3000` without asking.
