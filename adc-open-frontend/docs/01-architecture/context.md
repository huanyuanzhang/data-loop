# Architecture Context

```text
Browser
  -> Umi Max runtime (src/app.tsx)
  -> generated API client (src/services/ant-design-pro/)
  -> /api/*
       -> local Express mocks during npm start
       -> Cloudflare Hono worker for test/hosted demo traffic
```

The frontend defaults to the remote Cloudflare API outside development. In test
environment, `config/proxy.ts` forwards `/api/` to the hosted worker. The
frontend has no persistence layer; worker data is fixture-backed and ephemeral.
