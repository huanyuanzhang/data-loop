# project-async-integration

## Purpose

Modify queues, jobs, workers, schedulers, or event-driven flows according to the async patterns already present in this repository.

## Detected Async Locations

- `src`
- `src/hooks/web`
- `src/hooks/event`
- `src/locales`
- `src/assets/audio/im`
- `src/assets/audio`
- `src/directives/permission`

## Steps

1. Ensure `docs/90-tasks/<task-name>/plan.md` and `process.md` exist from the task templates, and that `docs/90-tasks/index.md` links to this task.
2. Identify the existing queue, worker, scheduler, or consumer pattern already used in this repo.
3. Keep producer and consumer contracts aligned in the same task.
4. Document retry, idempotency, and failure-handling behavior explicitly in `docs/90-tasks/<task-name>/process.md`.
5. Run the suggested verification command: `npm run build`.
6. If tests exist, run the suggested test command: `none`.
7. Update task status in `plan.md` / `process.md` after verification.

## Loaded Rules

- `async-job-and-mq-rules`
- `documentation-rules`

## Verification

- [ ] Existing async pattern was reused
- [ ] Retry / idempotency behavior is explicit
- [ ] Task folder, plan, process, and task index row were updated
- [ ] Operational impact was documented
