# Project Summary

`adc-open-frontend` is an Ant Design Pro v6 enterprise UI based on React 19,
Umi Max 4, antd 6, and ProComponents. Its browser application is in `src/` and
uses Umi configuration in `config/`. The active project direction is pure
frontend; backend integrations are out of scope unless explicitly introduced.

The active slim route set exposes login, welcome, an admin-only page, a rule
management table, the chatbot page, and exception pages. Generated OpenAPI
clients live in `src/services/ant-design-pro/` and must be regenerated with
`npm run openapi`, not edited directly.

## Commands

- `npm start`: Umi dev server with mock support
- `npm run dev`: Umi dev server without mocks
- `npm run start:prod`: Umi dev server connected to the production API without mocks
- `npm run build`: production build
- `npm run lint`: Biome lint plus TypeScript check
- `npm test`: Vitest suite
- `npx antd lint ./src`: Ant Design-specific checks

## System Boundaries

- Frontend runtime, routing, layout, requests, and access control: `src/` + `config/`
- API contract source and generated client: `config/oneapi.json` + `src/services/ant-design-pro/`

`cloudflare-worker/` and `mock/` are legacy starter-template fixtures retained
in the repository, not active boundaries for new work.
