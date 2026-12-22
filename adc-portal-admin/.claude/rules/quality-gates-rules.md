# Quality Gates Rules

## Compilation Gate

- Code must compile without errors
- Run `mvn compile` or equivalent before considering work complete
- Fix all compilation errors, not just the ones in modified files

## Testing Gate

- New code must have corresponding tests
- All existing tests must pass
- At minimum: verify the modified module compiles and tests pass

## Documentation Gate

- Feature docs must be created or updated for new/changed features
- Task folder must be updated to completed status after completion
- `docs/INDEX.md` must remain navigable after additions

## Contract Gate

- API contract (Apifox) must match implementation
- Error codes, request/response DTOs must be consistent across modules
- API paths must follow established conventions

## Code Review Gate

- Module boundaries must be respected
- No unnecessary coupling introduced
- Consistent naming and layering
- Error handling must be appropriate (not swallowed, not over-caught)
