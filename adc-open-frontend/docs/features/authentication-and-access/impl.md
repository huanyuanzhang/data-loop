# Authentication And Access Implementation

`src/pages/user/login/index.tsx` calls generated `login`, then invokes the
`fetchUserInfo` callback supplied by `src/app.tsx`. `getSafeRedirectUrl` accepts
only same-origin paths beginning with one slash; protocol-relative URLs are
rejected.

`mock/user.ts` maintains development-session access in module state and accepts
`admin` or `user` with password `ant.design`. The Cloudflare route currently
returns an admin identity for login and current-user calls. `src/access.ts`
translates `currentUser.access === 'admin'` into `canAdmin`.

When changing these flows, update the OpenAPI contract and generated API client
through `npm run openapi`; do not hand-edit `src/services/ant-design-pro/`.
