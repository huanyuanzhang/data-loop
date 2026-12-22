---
status: completed
owner: AI
source_paths:
  - src/pages/chatbot/index.tsx
  - src/pages/chatbot/service.ts
  - src/pages/chatbot/data.d.ts
  - src/pages/chatbot/style.ts
related_tasks:
  - docs/90-tasks/ai-initialization/plan.md
last_updated: 2026-09-08
---

# AI Chatbot

The chatbot page wraps Ant Design X streaming primitives in a multi-conversation
interface with Markdown replies and optional reasoning display.

```text
Sender -> OpenAIChatProvider -> streaming response -> parser -> Bubble.List / Think
```

| Document | Purpose |
| --- | --- |
| [design.md](design.md) | Conversation experience and limitations |
| [impl.md](impl.md) | Streaming provider and client state |
