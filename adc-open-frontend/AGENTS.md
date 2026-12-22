# Project AI Entry

This is the shared AI entry point for this repository. Claude, Codex, and
OpenCode load the same project context from here; tool-specific rules and
adapters remain in their own directories.

## Project Facts

- Stack: Umi Max 4, React 19, TypeScript, antd 6, ProComponents 3
- App source: `src/`; runtime configuration and routes: `config/`
- Generated OpenAPI client: `src/services/ant-design-pro/`
- Documentation entry: `docs/INDEX.md`

## Required Context

Before implementation, read only the context needed for the task:

1. `docs/INDEX.md`, then matching feature documentation in `docs/features/`
2. `docs/00-overview/project-summary.md` and `docs/01-architecture/module-boundaries.md`
3. `<tool-dir>/rules/documentation-rules.md` and `<tool-dir>/rules/quality-gates-rules.md`
4. The matching shared skill below, plus any rule it requires

Keep task records in `docs/90-tasks/<task-name>/` and update feature docs when
behavior changes.

## Shared Skills

All tools resolve these through `.agents/skills/`; `.claude/skills` and
`.codex/skills` are links to that directory.

| Skill | Use when |
| --- | --- |
| `antd` | Writing, debugging, querying, or migrating Ant Design components |
| `pro-page` | Adding or changing a page, route, CRUD flow, local service, or mock |
| `pro-upgrade` | Upgrading Ant Design Pro |
| `knowledge-base-generator` | Creating or refreshing the project knowledge base |
| `project-code-review` | Reviewing project changes before handoff |

Read the matching `.agents/skills/<skill>/SKILL.md` before using a skill.

## Project Constraints

- Before writing antd code, run `npx antd info <Component> --format json`.
- Keep page-specific code co-located in `src/pages/<feature>/`.
- Prefer Tailwind, `antd-style`, CSS Modules, then Less in that order.
- Do not modify `src/.umi/`; it is generated.
- Never hand-edit `src/services/ant-design-pro/`; regenerate it with
  `npm run openapi` only when a backend contract is introduced.
- Use Biome, not ESLint or Prettier.

## Verification

- `npm run lint`
- `npm test` when behavior or tests are affected
- `npx antd lint ./src` after antd code changes
- `npm run build` for release-facing or configuration changes
