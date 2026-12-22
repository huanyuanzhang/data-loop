# Task Process: decouple-pipeline-standalone-deploy

## Summary

- status: `in_progress`
- current_step: `fix-cors-for-standalone-pipeline`
- updated_at: `2026-06-26`

## Timeline

| Time | Stage | Note |
|---|---|---|
| 2026-06-25 | created | Task folder initialized |
| 2026-06-25 | implementation | Removed host-side joint build and `/pipeline/` static hosting assumptions |
| 2026-06-25 | implementation | Updated standalone pipeline frontend base path and internal links |
| 2026-06-25 | documentation | Synced micro-frontend docs to standalone repository/domain model |
| 2026-06-26 | bugfix | Pipeline 独立域名嵌入宿主后点击无法加载，根因是 wujie 跨域拉取入口页缺少 CORS 响应头 |
| 2026-06-26 | bugfix | Added `nginx.conf` with CORS headers to `pipline-frontend` and updated docs |

## Decisions

- Non-production host environments now point to `https://adc-pipline-frontend-test.deepway-inc.com/`
- Main repo no longer retains pipeline submodule build scripts or `/pipeline/` nginx fallback
- Standalone pipeline frontend builds from `/` while retaining `/pipeline/api/v1` as gateway path

## Blockers

- `pipeline` production-domain value is still unknown, so `.env.prod` in the host repo was not rewritten

## Verification

- `pnpm build:test`
- `npm run build:test` in `../pipline-frontend`
- Deploy `pipline-frontend/nginx.conf` to the actual Nginx serving `adc-pipline-frontend-test.deepway-inc.com`
- Verify browser can load `https://adc-pipline-frontend-test.deepway-inc.com/` with `Access-Control-Allow-Origin` header from a host portal origin
- Verify pipeline menu in host portal loads without CORS errors

## Next Steps

- Fill in the production pipeline domain when it is available and update host `.env.prod`
