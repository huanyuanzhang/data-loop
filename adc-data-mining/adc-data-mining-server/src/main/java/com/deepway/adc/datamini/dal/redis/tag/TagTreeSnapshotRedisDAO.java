package com.deepway.adc.datamini.dal.redis.tag;

import com.deepway.adc.framework.common.util.json.JsonUtils;
import com.deepway.adc.datamini.service.dto.tag.TagTreeDTO;
import jakarta.annotation.Resource;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Repository;

import java.util.concurrent.TimeUnit;

/**
 * 标签树物化快照 Redis DAO。
 */
@Repository
public class TagTreeSnapshotRedisDAO {

    private static final String TAG_TREE_SNAPSHOT_KEY = "mining:tag-tree:snapshot:%s";
    private static final long TAG_TREE_SNAPSHOT_EXPIRE_HOURS = 2L;

    @Resource
    private StringRedisTemplate stringRedisTemplate;

    /** 读取已经应用 workingPatch 的完整物化树；缓存不存在时返回空。 */
    public TagTreeDTO get(String tagTreeSnapshotCacheKey) {
        String tagTreeSnapshotJson = stringRedisTemplate.opsForValue().get(formatKey(tagTreeSnapshotCacheKey));
        return tagTreeSnapshotJson == null ? null : JsonUtils.parseObject(tagTreeSnapshotJson, TagTreeDTO.class);
    }

    /**
     * 保存物化树并设置有限过期时间，避免废弃历史版本永久占用 Redis。
     */
    public void set(String tagTreeSnapshotCacheKey, TagTreeDTO tagTreeSnapshot) {
        stringRedisTemplate.opsForValue().set(formatKey(tagTreeSnapshotCacheKey),
                JsonUtils.toJsonString(tagTreeSnapshot), TAG_TREE_SNAPSHOT_EXPIRE_HOURS, TimeUnit.HOURS);
    }

    private static String formatKey(String tagTreeSnapshotCacheKey) {
        return String.format(TAG_TREE_SNAPSHOT_KEY, tagTreeSnapshotCacheKey);
    }
}
