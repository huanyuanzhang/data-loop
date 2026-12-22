package com.deepway.adc.data.management.job;

import com.deepway.adc.data.management.dal.dataobject.slice.SliceDataDO;
import com.deepway.adc.data.management.dal.mysql.slice.SliceDataMapper;
import com.deepway.adc.data.management.dal.redis.RedisKeyConstants;
import com.deepway.adc.data.management.enums.slice.SliceDataStatusEnum;
import com.deepway.adc.data.management.framework.biz.config.DataBizProperties;
import com.deepway.adc.data.management.framework.datalake.config.DataLakeProperties;
import com.deepway.adc.data.management.service.slice.SliceDataService;
import com.deepway.adc.framework.tenant.core.aop.TenantIgnore;
import com.deepway.adc.framework.tenant.core.util.TenantUtils;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.LocalDateTime;
import java.util.List;
import java.util.concurrent.TimeUnit;

/**
 * 切clip流水线触发兜底定时任务。
 * <p>
 * 解压消费/切片入库流程中触发切clip流水线失败时（重试耗尽仅告警，状态保持 created）或进程中断
 * 导致状态停留在 created，本任务周期扫描更新时间超过 N 分钟仍为 created 的
 * alg+PingCode 切片，重新触发切clip流水线（按 update_time 判断：解压完成置 created 时
 * 同步刷新 update_time，解压耗时不影响阈值）；重触发内部仍带 3 次重试，
 * 再失败由 @Recover 告警，状态保持 created 等待下一轮兜底。
 * 分布式单实例由 ScheduledTaskLockAspect 保证；@TenantIgnore 跨租户扫描（SQL 排除 L2 租户），
 * 触发流水线的租户按 sliceData.tenantId 显式注入。
 */
@Slf4j
@Component
@EnableScheduling
@RequiredArgsConstructor
public class ClipPipelineRecoveryJob {

    /**
     * 单切片抢锁等待时间（秒），拿不到说明有并发触发在处理，跳过
     */
    private static final long LOCK_WAIT_SECONDS = 2L;

    private final DataBizProperties dataBizProperties;
    private final DataLakeProperties dataLakeProperties;
    private final SliceDataMapper sliceDataMapper;
    private final SliceDataService sliceDataService;
    private final RedissonClient redissonClient;

    @TenantIgnore
    @Scheduled(fixedDelay = 600_000L, initialDelay = 120_000L)
    public void retriggerClipPipeline() {
        if (!Boolean.TRUE.equals(dataBizProperties.getClipPipelineRecoveryEnabled())) {
            return;
        }
        Integer batchSize = dataBizProperties.getClipPipelineRecoveryBatchSize();
        LocalDateTime olderThan = LocalDateTime.now()
                .minusMinutes(dataBizProperties.getClipPipelineRecoveryMinAgeMinutes());
        List<SliceDataDO> slices = sliceDataMapper.selectClipPipelineRecoverySlices(olderThan,
                dataLakeProperties.getL2TenantId(),
                batchSize == null ? 100 : batchSize);
        if (slices.isEmpty()) {
            return;
        }
        log.info("[retriggerClipPipeline][扫描到 {} 个待兜底重触发切clip的切片]", slices.size());

        int triggered = 0;
        for (SliceDataDO sliceData : slices) {
            try {
                if (retriggerOne(sliceData)) {
                    triggered++;
                }
            } catch (Exception e) {
                log.error("[retriggerClipPipeline][单项处理失败跳过, sliceDataNo:{}, id:{}]",
                        sliceData.getSliceDataNo(), sliceData.getId(), e);
            }
        }
        log.info("[retriggerClipPipeline][本轮完成, scanned:{}, triggered:{}]", slices.size(), triggered);
    }

    private boolean retriggerOne(SliceDataDO sliceData) {
        RLock lock = redissonClient.getLock(RedisKeyConstants.LOCK_SLICE_CLIP_TRIGGER_PREFIX
                + sliceData.getSliceDataNo());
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
            // 租户上下文按切片所属租户注入（扫描为跨租户）；锁内复查状态，防止与在途触发并发
            return TenantUtils.execute(sliceData.getTenantId(), () -> {
                SliceDataDO current = sliceDataMapper.selectById(sliceData.getId());
                if (current == null || !isRecoverableStatus(current.getStatus())) {
                    return false;
                }
                return sliceDataService.triggerClipPipeline(current);
            });
        } finally {
            lock.unlock();
        }
    }

    private boolean isRecoverableStatus(String status) {
        return SliceDataStatusEnum.CREATED.getStatus().equalsIgnoreCase(status);
    }

}
