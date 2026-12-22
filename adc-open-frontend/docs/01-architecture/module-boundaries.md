# Module Boundaries

| Area | Responsibility | Boundary |
| --- | --- | --- |
| `config/` | Umi, routes, proxy, OpenAPI generation, layout defaults | Do not put page behavior here. |
| `src/app.tsx` | runtime layout, initial user load, request base URL | Keep page-specific state out. |
| `src/pages/` | route components and co-located feature code | New page behavior belongs with its route. |
| `src/components/` | reusable presentation and layout elements | Do not import page-specific state. |
| `src/services/ant-design-pro/` | generated API client | Never hand-edit; regenerate from `config/oneapi.json`. |
| `mock/` | legacy starter-template fixtures | Do not extend for new product behavior. |
| `cloudflare-worker/` | legacy starter-template fixture | Do not extend for this pure frontend project. |

If a backend contract is introduced later, define it in Apifox/OpenAPI and then
regenerate the client. Until then, do not create backend ownership in this repo.
