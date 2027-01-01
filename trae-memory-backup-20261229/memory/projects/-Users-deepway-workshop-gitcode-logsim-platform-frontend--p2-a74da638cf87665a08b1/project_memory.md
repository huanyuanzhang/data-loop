## Hard Constraints
- The project is a micro-frontend sub-application split from the backend monorepo's `frontend/` directory, supporting both independent access and Wujie embedding
- API requests must use the unified `API_BASE_URL` (from `VITE_API_BASE_URL`, default `/logsim`), with `buildApiUrl` ensuring download/preview links go through the gateway
- Token injection priority: Wujie props → localStorage → sessionStorage
- Response errors must be unified via `notifyApiError` with 2.5s deduplication
- Lazy loading failures must trigger automatic page refresh via `lazyWithRetry.ts`
- When in Wujie embedded mode (`__POWERED_BY_WUJIE__` or `$wujie.props.embedded`), the sidebar should not be rendered
- Cross-application navigation uses Wujie bus event `micro:navigate` with payload `{ path, query }` to trigger main application routing

## Engineering Conventions
- API files are split by business domain in `src/api/`
- Type definitions and constants are stored in `types/` and `constants/` directories
- Pages are organized by business domain in `src/pages/`
- DTO to domain model conversion uses `toXxx` functions to transform backend DTOs (numeric IDs, snake_case fields) to frontend models (string IDs, camelCase fields)
- Pagination uses `usePageQuery.ts` with race condition protection (requestId to discard stale responses) and quiet refresh

## Lessons Learned
- Legacy routes from before the split are handled via `LegacySimRedirect` and `legacySimRedirect()` to maintain compatibility
- Using `window.parent.location` for cross-application navigation causes full page refresh; Wujie bus event is preferred for SPA navigation