---
status: completed
owner: AI
source_paths:
  - src/pages/user/login/index.tsx
  - src/access.ts
  - src/app.tsx
  - src/services/ant-design-pro/api.ts
  - mock/user.ts
  - cloudflare-worker/src/routes/user.ts
related_tasks:
  - docs/90-tasks/ai-initialization/plan.md
last_updated: 2026-09-08
---

# Authentication And Access

The login page supports account-password and mobile-code flows. Successful login
refreshes the Umi initial state and returns to a validated local redirect path.

```text
Login form -> POST /api/login/account -> GET /api/currentUser -> initial state -> access.canAdmin
```

| Document | Purpose |
| --- | --- |
| [design.md](design.md) | Authentication UX and safety decisions |
| [impl.md](impl.md) | API flow, redirect policy, and mock behavior |
