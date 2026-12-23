package com.deepway.mining.interfaces.rest;

import java.util.concurrent.ConcurrentHashMap;

/**
 * 按 TTL 缓存核验通过的 token：门户结果页批量走 blob 通道取帧图，每个请求都远端核验会打爆门户。
 * 只缓存成功结果（失败 token 次次不同，缓存无意义）；缓存窗口即「门户侧刚失效仍可用」的时长，
 * 默认 60s 可配；token 明文作 key 仅存进程内存且随 TTL 过期，不落日志不落库。
 */
public class CachingPortalTokenVerifier implements PortalTokenVerifier {
    private static final int MAX_ENTRIES = 10_000;

    private final PortalTokenVerifier delegate;
    private final long ttlNanos;
    private final ConcurrentHashMap<String, CacheEntry> cache = new ConcurrentHashMap<>();

    public CachingPortalTokenVerifier(PortalTokenVerifier delegate, long ttlSeconds) {
        this.delegate = delegate;
        this.ttlNanos = Math.max(0, ttlSeconds) * 1_000_000_000L;
    }

    @Override
    public String verify(String accessToken) {
        long now = System.nanoTime();
        CacheEntry hit = cache.get(accessToken);
        if (hit != null && hit.expireAtNanos() > now) {
            return hit.userId();
        }
        String userId = delegate.verify(accessToken);
        if (userId != null) {
            if (cache.size() >= MAX_ENTRIES) {
                purge(now);
            }
            cache.put(accessToken, new CacheEntry(userId, now + ttlNanos));
        }
        return userId;
    }

    private void purge(long now) {
        cache.values().removeIf(entry -> entry.expireAtNanos() <= now);
        if (cache.size() >= MAX_ENTRIES) {
            cache.clear();
        }
    }

    private record CacheEntry(String userId, long expireAtNanos) {}
}
