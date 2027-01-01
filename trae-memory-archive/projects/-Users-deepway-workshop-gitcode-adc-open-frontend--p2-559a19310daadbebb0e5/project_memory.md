## Hard Constraints
- appSecret must be placed in the frontend and obtained via environment variables
- .env files containing appSecret must be committed to the repository (not ignored by git)
- Development environment requests to /open/... must be proxied through localhost:8000 dev server to avoid CORS preflight issues
- SLB only forwards HTTPS 443 port traffic; HTTP 80 port requests return 503

## Engineering Conventions
- Umi framework is used for environment variable loading and configuration
- API requests to /open/rpc-api/collection/tagging-station/* require HMAC-SHA256 signature headers (X-App-Key, X-Timestamp, X-Nonce, X-Signature)
- nginx.conf contains SPA fallback configuration: try_files $uri $uri/index.html /index.html

## Lessons Learned
- CORS preflight (OPTIONS requests) blocks custom signature headers when making cross-origin requests directly from the browser
- SLB health check configuration (interval, timeout, threshold) affects pod readiness detection during cold starts
- Umi does not automatically load .env.{UMI_ENV} files; manual environment-specific env file loading logic must be added in config.ts to correctly inject appKey and appSecret for different environments