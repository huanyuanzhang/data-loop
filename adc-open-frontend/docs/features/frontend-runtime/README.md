---
status: completed
owner: AI
source_paths:
  - config/config.ts
  - config/routes.ts
  - src/app.tsx
  - src/requestErrorConfig.ts
  - src/access.ts
related_tasks:
  - docs/90-tasks/ai-initialization/plan.md
  - docs/90-tasks/disable-utoopack-for-wujie-20260914/plan.md
last_updated: 2026-09-14
---

# Frontend Runtime

The Umi Max runtime provides routes, ProLayout, initial state, request handling,
and access control for the browser application.

Environment-specific local startup commands use `UMI_ENV` and disable mocks for
pre-production and production APIs. Use `npm run start:prod` to start the local
development server against the production environment.

```text
config/config.ts -> routes + plugins -> src/app.tsx -> page components
```

| Decision | Reason |
| --- | --- |
| Declarative routes in `config/routes.ts` | Keeps menu and page ownership explicit. |
| Initial user fetch in `getInitialState` | Makes current user available to layout and access rules. |
| Shared request error config | Presents consistent business, transport, and offline errors. |
| Webpack production bundles | Wujie injects external scripts as inline scripts; Webpack avoids UtooPack's runtime dependency on `document.currentScript.src`. |

| Document | Purpose |
| --- | --- |
| [design.md](design.md) | Product and architectural intent |
| [impl.md](impl.md) | Runtime flow and maintenance details |
