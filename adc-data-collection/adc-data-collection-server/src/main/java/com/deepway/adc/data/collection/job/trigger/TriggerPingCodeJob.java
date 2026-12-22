package com.deepway.adc.data.collection.job.trigger;

import com.deepway.adc.data.collection.service.trigger.TriggerEventService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Trigger PingCode 相关定时任务。
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class TriggerPingCodeJob {

    /**
     * PingCode 缓存刷新间隔：10 分钟。
     */
    private static final long CACHE_REFRESH_INTERVAL_MILLIS = 10 * 60 * 1000L;

    private final TriggerEventService triggerEventService;

    /**
     * 刷新 PingCode 车辆选项反向缓存（车号 -> option _id）。
     * initialDelay=0 确保项目启动时立即执行一次，此后每 10 分钟刷新。
     */
    @Scheduled(fixedDelay = CACHE_REFRESH_INTERVAL_MILLIS)
    public void refreshVehicleOptionCacheScheduled() {
        try {
            triggerEventService.refreshVehicleOptionCache();
        } catch (Exception e) {
            log.warn("refreshVehicleOptionCacheScheduled,PingCode 车辆选项缓存刷新失败,Exception={}", e.getMessage(), e);
        }
    }

    /**
     * 刷新 PingCode 项目成员反向缓存（display_name -> user id），供创建工单时反查责任人。
     * initialDelay=0 确保启动时立即预热，此后每 10 分钟刷新。
     */
    @Scheduled(fixedDelay = CACHE_REFRESH_INTERVAL_MILLIS, initialDelay = 0)
    public void refreshProjectMemberCacheScheduled() {
        try {
            triggerEventService.refreshProjectMemberCache();
        } catch (Exception e) {
            log.warn("refreshProjectMemberCacheScheduled,PingCode 成员缓存刷新失败,Exception={}", e.getMessage(), e);
        }
    }
}
