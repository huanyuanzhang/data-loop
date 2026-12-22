# Frontend Runtime Implementation

`config/config.ts` registers Umi Max plugins for layout, initial state, access,
locale, request, React Query, OpenAPI, mocks, and Tailwind. `config/routes.ts`
maps visible routes and exposes the open platform administration routes under
`/open-platform-admin`.

`src/app.tsx` fetches `/api/currentUser` away from login routes. Failure routes
to `/user/login` with a same-origin redirect target. Its `layout` export builds
ProLayout actions, avatars, footer, setting drawer, and client-side access
redirection. `src/requestErrorConfig.ts` maps the service response envelope to
messages or notifications and has an offline branch.

The project uses Umi's default Webpack bundler. Do not enable `utoopack` while
the application is mounted by Wujie: Wujie executes fetched external scripts as
inline iframe scripts, while the UtooPack chunk runtime reads
`document.currentScript.src`. The resulting null `src` prevents chunk
registration. Markdown files continue to use `config/md-raw-loader.cjs` through
`chainWebpack`. `esbuildMinifyIIFE` remains enabled so helper names emitted in
separate Webpack chunks cannot collide at runtime.

Maintenance notes:

- Keep route components under `src/pages/` and add a route in `config/routes.ts`.
- Use the existing generated request client for endpoints declared in OpenAPI.
- Update `src/access.ts` only when the user model and backend permission contract change together.
