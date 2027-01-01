## Hard Constraints
- Do not modify any project files without explicit user permission

## Lessons Learned
- Xtreme1 project on Apple Silicon (arm64) cannot directly pull mysql:5.7, must add platform: linux/amd64 in docker-compose.override.yml to enable QEMU emulation
- The original bitnami/minio:2022.9.1 image no longer exists on Docker Hub; it must be replaced with bitnamilegacy/minio:2022.9.1, and also requires platform: linux/amd64 for arm64 compatibility
- Public free Docker registry mirror nodes may trigger 403 busy/rate-limit errors; reordering the mirror list to use a different stable source as primary can resolve pull failures
- When Docker pull is interrupted by Ctrl+C, corrupted partial layer data in containerd storage will cause "magic number mismatch" errors; restarting Docker Desktop clears the incomplete cache and resolves the error