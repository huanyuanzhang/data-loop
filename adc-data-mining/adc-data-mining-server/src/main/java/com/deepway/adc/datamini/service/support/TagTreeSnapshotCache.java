package com.deepway.adc.datamini.service.support;

import com.deepway.adc.datamini.service.dto.tag.TagTreeDTO;
import com.deepway.adc.datamini.convert.tag.TagTreeAssembler;
import com.deepway.adc.datamini.dal.dataobject.tag.TagTreeVersionDO;
import com.deepway.adc.datamini.dal.redis.tag.TagTreeSnapshotRedisDAO;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.util.Objects;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.function.Supplier;

/**
 * 标签树版本快照的 Redis 和进程内两级缓存。
 */
@Component
@Slf4j
public class TagTreeSnapshotCache {

    private static final int MAXIMUM_LOCAL_CACHE_SIZE = 128;

    @Resource
    private TagTreeSnapshotRedisDAO tagTreeSnapshotRedisDAO;

    private final ConcurrentMap<String, SnapshotCacheEntry> tagTreeSnapshotCacheEntryMap =
            new ConcurrentHashMap<>();

    /**
     * 按“进程内索引 -> Redis 物化快照 -> 版本表基线与净变更”的顺序读取版本树。
     *
     * <p>加载器只在两级缓存同时未命中时执行，避免每次分层查询都解析万级 JSON。</p>
     */
    public SnapshotCacheEntry get(TagTreeVersionDO tagTreeVersion, Supplier<TagTreeDTO> tagTreeSnapshotLoader) {
        clearLocalCacheWhenNecessary();
        String tagTreeSnapshotCacheKey = buildCacheKey(tagTreeVersion);
        return tagTreeSnapshotCacheEntryMap.computeIfAbsent(tagTreeSnapshotCacheKey, unusedCacheKey -> {
            TagTreeDTO tagTreeSnapshot = getFromRedis(tagTreeSnapshotCacheKey);
            if (tagTreeSnapshot == null) {
                tagTreeSnapshot = tagTreeSnapshotLoader.get();
                setToRedis(tagTreeSnapshotCacheKey, tagTreeSnapshot);
            }
            return new SnapshotCacheEntry(tagTreeSnapshot, new TagTreeSnapshotIndex(tagTreeSnapshot));
        });
    }

    /**
     * 草稿编辑完成后同步更新本地索引和 Redis 物化快照。
     *
     * <p>同一版本旧更新时间对应的本地缓存立即移除，跨实例缓存通过新 key 自然失效。</p>
     */
    public void put(TagTreeVersionDO tagTreeVersion, TagTreeDTO tagTreeSnapshot) {
        clearLocalCacheWhenNecessary();
        String tagTreeSnapshotCacheKey = buildCacheKey(tagTreeVersion);
        tagTreeSnapshotCacheEntryMap.keySet().removeIf(existingTagTreeSnapshotCacheKey ->
                existingTagTreeSnapshotCacheKey.startsWith(tagTreeVersion.getId() + ":"));
        TagTreeDTO cachedTagTreeSnapshot = TagTreeAssembler.deepCopy(tagTreeSnapshot);
        tagTreeSnapshotCacheEntryMap.put(tagTreeSnapshotCacheKey,
                new SnapshotCacheEntry(cachedTagTreeSnapshot, new TagTreeSnapshotIndex(cachedTagTreeSnapshot)));
        setToRedis(tagTreeSnapshotCacheKey, cachedTagTreeSnapshot);
    }

    private TagTreeDTO getFromRedis(String tagTreeSnapshotCacheKey) {
        try {
            return tagTreeSnapshotRedisDAO.get(tagTreeSnapshotCacheKey);
        } catch (RuntimeException redisAccessException) {
            // Redis 仅承担缓存职责，故障时回源版本表，不能阻断标签管理主流程。
            log.warn("读取标签树快照缓存失败，cacheKey={}", tagTreeSnapshotCacheKey, redisAccessException);
            return null;
        }
    }

    private void setToRedis(String tagTreeSnapshotCacheKey, TagTreeDTO tagTreeSnapshot) {
        try {
            tagTreeSnapshotRedisDAO.set(tagTreeSnapshotCacheKey, tagTreeSnapshot);
        } catch (RuntimeException redisAccessException) {
            log.warn("写入标签树快照缓存失败，cacheKey={}", tagTreeSnapshotCacheKey, redisAccessException);
        }
    }

    private void clearLocalCacheWhenNecessary() {
        // 本地索引只做热点加速，达到上限时整体清理，避免历史版本查询导致内存无限增长。
        if (tagTreeSnapshotCacheEntryMap.size() >= MAXIMUM_LOCAL_CACHE_SIZE) {
            tagTreeSnapshotCacheEntryMap.clear();
        }
    }

    private String buildCacheKey(TagTreeVersionDO tagTreeVersion) {
        // update_time 随草稿内容更新，既能跨实例失效，又无须读取或计算 JSON 大字段摘要。
        String tagTreeVersionUpdateTime = Objects.toString(tagTreeVersion.getUpdateTime(), "0");
        return tagTreeVersion.getId() + ":" + tagTreeVersionUpdateTime;
    }

    /**
     * 同一份物化快照及其只读索引。
     */
    public record SnapshotCacheEntry(TagTreeDTO tagTreeSnapshot, TagTreeSnapshotIndex tagTreeSnapshotIndex) {
    }
}
