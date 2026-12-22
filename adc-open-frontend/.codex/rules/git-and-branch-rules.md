# Git and Branch Rules

## Branch Naming

- Feature branches: `feature/<module>/<short-description>`
- Bug fix branches: `fix/<module>/<short-description>`
- Release branches: `release/<version>`
- Hotfix branches: `hotfix/<short-description>`

## AI Asset Domain Branches

For this repository, keep long-lived collaboration branches by asset domain:

- `main` — stable, team-consumable initialization output
- `track/common` — shared rules, shared builtin skills, shared agents, shared bootstrap behavior
- `track/backend` — backend initialization capabilities
- `track/frontend` — frontend initialization capabilities

Short-lived work branches should be cut from the matching track:

- `feature/common/<topic>`
- `feature/backend/<topic>`
- `feature/frontend/<topic>`
- `fix/common/<topic>`
- `fix/backend/<topic>`
- `fix/frontend/<topic>`

Do not use domain branches as separate truth sources for duplicated assets. Shared assets must still converge back to the common fact source.

## Commit Messages

- Format: `<type>(<scope>): <subject>`
- Types: `feat`, `fix`, `refactor`, `test`, `docs`, `chore`, `style`
- Subject: imperative mood, no period, max 72 chars
- Body (optional): explain what and why, not how

## Commit Rules

- One logical change per commit
- No broken commits (must compile and pass tests)
- No large binary files in commits
- No commits with debug code, TODOs, or commented-out code
- No direct commits to `main` or `master` branch

## Merge

- Use squash merge for feature branches
- Linear history preferred
- Resolve conflicts in feature branch, not on main
- Promote `feature/*` into the matching `track/*` branch first, then merge validated domain changes into `main`
