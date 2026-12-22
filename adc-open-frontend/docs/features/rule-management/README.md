---
status: completed
owner: AI
source_paths:
  - src/pages/table-list/index.tsx
  - src/pages/table-list/components/CreateForm.tsx
  - src/pages/table-list/components/UpdateForm.tsx
  - src/services/ant-design-pro/api.ts
  - mock/listTableList.ts
  - cloudflare-worker/src/routes/table.ts
related_tasks:
  - docs/90-tasks/ai-initialization/plan.md
last_updated: 2026-09-08
---

# Rule Management

The `/list` route demonstrates server-backed list, create, update, selection,
detail, and bulk-delete workflows with ProTable and React Query mutations.

```text
ProTable request -> GET /api/rule
Modal or steps form -> POST /api/rule(method=post|update|delete) -> invalidate ['rule'] -> reload table
```

| Document | Purpose |
| --- | --- |
| [design.md](design.md) | Management workflow intent |
| [impl.md](impl.md) | Page, mutation, and API details |
