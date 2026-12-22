---
name: pro-page
description: Create or change business pages, routes, and standard CRUD flows in this Ant Design Pro project. Use for requests such as a new management page, list/table page, detail page, form flow, route, menu entry, or page-local API and mock work. Do not use for generated OpenAPI services or a pure antd API question.
---

# Ant Design Pro Page Development

Build on the project's Umi Max route configuration and page co-location conventions. Keep the implementation scoped to the requested page and its route.

## Start With Context

1. Read the relevant route branch in `config/routes.ts`, `src/access.ts`, and the closest existing page. Use `src/pages/table-list/` as the default CRUD reference.
2. Establish the API contract before creating a CRUD UI: list response shape, identifier, supported filters, create/update payloads, and deletion behavior. Do not invent fields or endpoints. Ask only for missing contract details that block implementation.
3. Before adding a direct antd import, run `npx antd info <Component> --format json`. For ProComponents, inspect the closest local usage before choosing an API.

## Page Shape

Keep business code co-located under `src/pages/<feature>/`:

```text
src/pages/<feature>/
├── index.tsx       # Route component
├── data.d.ts       # Page-local types, when not generated from OpenAPI
├── service.ts       # Page-local API functions
├── _mock.ts         # Optional local mock handler
└── components/      # Create/edit/detail components when they are not shared
```

- Never edit `src/services/ant-design-pro/`; regenerate that directory with `npm run openapi` when the API belongs to the generated client.
- Use `request` from `@umijs/max` in page-local `service.ts`. Reuse the central error handling in `src/requestErrorConfig.ts`; do not add page-specific global error handling.
- Use ProTable's `request` for ordinary server-backed list data. Use `@tanstack/react-query` mutations for create, update, and delete, then reload the table and invalidate the matching query key.
- Keep local presentation state in the page or its direct components. Use `useModel` only for state genuinely shared across routes.
- Add `_mock.ts` only when the page must be usable without a backend. Match the existing Express-style mock convention.

## CRUD Baseline

For a standard management page, implement only the operations supported by the confirmed API:

1. A typed list request with server pagination, filtering, and sorting only when the API supports them.
2. `ProTable` columns with a stable `rowKey`; keep non-searchable columns out of the search form.
3. Page-local create/edit components when the form is more than a trivial inline action. Reuse a single input type where create and update contracts are identical.
4. Mutation feedback through `message.useMessage`, table reload after success, and a clear failure path.
5. Row or batch deletion only after a confirmation interaction. Do not display controls that the API or access model cannot perform.

Use `PageContainer`, `ProTable`, and the project's current icon/button conventions. Prefer design tokens, Tailwind layout utilities, or `antd-style`; do not add broad `.ant-*` overrides.

## Routes, Menus, And Access

- Add the route in `config/routes.ts` next to the related feature. The `component` path is relative to `src/pages`.
- Preserve the route naming style already used by the active configuration. The current slim configuration uses human-readable Chinese `name` values. Only add entries to all locale `menu.ts` files when the route uses a `menu.xxx` message key.
- Use an `access` value only when it already exists in `src/access.ts`, unless the task explicitly includes a new permission rule.
- Add redirects only for route groups with a clear default child. Do not create an empty parent menu or speculative nested route hierarchy.

## Verification

After implementation:

1. Run `npx antd lint <changed-page-path> --format json` when antd code changed.
2. Run focused tests for the page when they exist or the page has non-trivial behavior.
3. Run `npm run lint`. Run `npm run test` when the change affects shared behavior or adds tests.
4. Report the exact route, files, API assumptions, and commands run. State any API behavior intentionally left out because it was not specified.
