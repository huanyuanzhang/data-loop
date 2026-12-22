package com.deepway.adc.data.management.job;

import com.deepway.adc.data.management.dal.dataobject.clip.ArtifactDO;
import com.deepway.adc.data.management.dal.dataobject.clip.ClipDO;
import com.deepway.adc.data.management.dal.mysql.clip.ArtifactMapper;
import com.deepway.adc.data.management.dal.mysql.clip.ClipMapper;
import com.deepway.adc.data.management.dal.redis.RedisKeyConstants;
import com.deepway.adc.data.management.enums.clip.ClipArtifactTypeEnum;
import com.deepway.adc.data.management.enums.clip.ClipProcessStatusEnum;
import com.deepway.adc.data.management.framework.biz.config.DataBizProperties;
import com.deepway.adc.framework.tenant.core.aop.TenantIgnore;
import com.deepway.adc.framework.tenant.core.util.TenantUtils;
import com.deepway.adc.data.management.service.clip.ClipService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;

/**
 * Clip 标准化触发兜底定时任务。
 * <p>
 * 切分回调消费中触发标准化失败时（流水线平台不可用、进程重启等），异常被吞掉且 MQ 重投因 clip 已存在
 * 不会再触发，clip 会卡在 SEGMENTED。本任务周期扫描创建超过 N 分钟仍为 SEGMENTED 且存在可用
 * raw_segment 产物的 clip，重新触发标准化；若重触发仍失败则置为 FAILED 暴露问题供人工排查，
 * 不再无限期重试，同时可修复历史卡住的存量数据。
 * 分布式单实例由 ScheduledTaskLockAspect 保证；@TenantIgnore 跨租户扫描，
 * 触发流水线的租户按 clip.tenantId 显式传入。
 */
@Slf4j
@Component
@EnableScheduling
@RequiredArgsConstructor
public class ClipStandardizeRecoveryJob {

    /**
     * 单 clip 抢锁等待时间（秒），拿不到说明有并发触发在处理，跳过
     */
    private static final long LOCK_WAIT_SECONDS = 2L;

    private final DataBizProperties dataBizProperties;
    private final ClipMapper clipMapper;
    private final ArtifactMapper artifactMapper;
    private final ClipService clipService;
    private final RedissonClient redissonClient;

    @TenantIgnore
    @Scheduled(fixedDelay = 600_000L, initialDelay = 180_000L)
    public void retriggerStandardize() {
        if (!Boolean.TRUE.equals(dataBizProperties.getClipStandardizeRecoveryEnabled())) {
            return;
        }
        Integer batchSize = dataBizProperties.getClipStandardizeRecoveryBatchSize();
        LocalDateTime olderThan = LocalDateTime.now()
                .minusMinutes(dataBizProperties.getClipStandardizeRecoveryMinAgeMinutes());
        List<ClipDO> clips = clipMapper.selectStandardizeRecoveryClips(olderThan,
                batchSize == null ? 100 : batchSize);
        if (clips.isEmpty()) {
            return;
        }
        log.info("[retriggerStandardize][扫描到 {} 个 SEGMENTED 超时 clip，开始重触发标准化]", clips.size());

        // 批量取 raw_segment 产物路径（触发流水线需要 clipPath = raw_segment_path 的父目录）
        Map<Long, String> rawSegmentUriByClipId = artifactMapper
                .selectAvailableByClipIdsAndType(
                        clips.stream().map(ClipDO::getId).collect(Collectors.toList()),
                        ClipArtifactTypeEnum.RAW_SEGMENT.getType())
                .stream()
                .collect(Collectors.toMap(ArtifactDO::getClipId, ArtifactDO::getStorageUri, (a, b) -> a));

        int triggered = 0;
        for (ClipDO clip : clips) {
            try {
                if (retriggerOne(clip, rawSegmentUriByClipId.get(clip.getId()))) {
                    triggered++;
                }
            } catch (Exception e) {
                log.error("[retriggerStandardize][单项处理失败跳过, clipNo:{}, id:{}]",
                        clip.getClipNo(), clip.getId(), e);
            }
        }
        log.info("[retriggerStandardize][本轮完成, scanned:{}, triggered:{}]", clips.size(), triggered);
    }

    private boolean retriggerOne(ClipDO clip, String rawSegmentUri) {
        if (rawSegmentUri == null || rawSegmentUri.isEmpty()) {
            log.warn("[retriggerStandardize][无可用 raw_segment 产物,跳过, clipNo:{}, id:{}]",
                    clip.getClipNo(), clip.getId());
            return false;
        }
        RLock lock = redissonClient.getLock(RedisKeyConstants.LOCK_CLIP_STANDARDIZE_TRIGGER_PREFIX
                + clip.getClipNo());
        boolean locked;
        try {
            locked = lock.tryLock(LOCK_WAIT_SECONDS, -1, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
        if (!locked) {
            return false;
        }
        try {
            // 租户上下文按 clip 所属租户注入（扫描为跨租户）；锁内复查状态，防止与在途触发/回调并发
            return TenantUtils.execute(clip.getTenantId(), () -> {
                ClipDO current = clipMapper.selectById(clip.getId());
                if (current == null
                        || !ClipProcessStatusEnum.SEGMENTED.getStatus().equalsIgnoreCase(current.getProcessStatus())) {
                    return false;
                }
                boolean success = clipService.triggerStandardize(current, rawSegmentUri);
                if (!success) {
                    // MQ 消费重试 + 本轮兜底仍失败，大概率是环境/数据问题，置失败态暴露出来供人工排查
                    markFailed(current);
                    return false;
                }
                return success;
            });
        } finally {
            lock.unlock();
        }
    }

    private void markFailed(ClipDO clip) {
        try {
            ClipDO newClipDo = new ClipDO();
            newClipDo.setId(clip.getId());
            newClipDo.setProcessStatus(ClipProcessStatusEnum.FAILED.getStatus());
            clipMapper.updateById(newClipDo);
            log.error("[retriggerStandardize][重触发标准化最终失败,置为FAILED, clipNo:{}, id:{}]",
                    clip.getClipNo(), clip.getId());
        } catch (Exception e) {
            log.error("[retriggerStandardize][置为FAILED失败,留待下轮重试, clipNo:{}, id:{}]",
                    clip.getClipNo(), clip.getId(), e);
        }
    }

}
