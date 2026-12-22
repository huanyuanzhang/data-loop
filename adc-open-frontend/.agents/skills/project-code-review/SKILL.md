# project-code-review

## Purpose

Review changes against this repository's detected architecture, active rules, tests, and docs requirements.

## Review Focus

1. Whether the change landed in the correct existing module or source path
2. Whether API contract, database, async, and storage changes loaded the correct project skill
3. Whether validation and tests match the repo's actual toolchain
4. Whether `docs/features/` and `docs/INDEX.md` were updated when behavior changed
5. Whether `docs/90-tasks/<task-name>/plan.md`, `process.md`, and `docs/90-tasks/index.md` were maintained correctly
6. Whether the implementation introduced a new pattern that conflicts with the current repository structure

## Detected Review Anchors

### Source paths
- `src`
- `config`

### Test paths
- `tests`
- `tests/__mocks__`

### Verify command
- `npm run build`

### Test command
- `npm test`

## Loaded Rules

- `documentation-rules`
- `quality-gates-rules`

## Verification

- [ ] Findings are based on real repo structure, not a generic template
- [ ] Missing task folder / plan / process / task index updates are called out as issues
- [ ] Contract / schema / async / storage issues are called out as blockers when applicable
- [ ] Missing docs updates are treated as issues, not optional follow-up
