package com.deepway.adc.data.collection.job.trigger;

import com.deepway.adc.data.collection.service.trigger.TriggerDiskAlertService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 磁盘使用率告警定时任务。
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class TriggerDiskAlertJob {

    /**
     * 扫描间隔：5 分钟。
     */
    private static final long SCAN_INTERVAL_MILLIS = 5 * 60 * 1000L;

    private final TriggerDiskAlertService triggerDiskAlertService;

    /**
     * 定时检查磁盘使用率，超阈值车辆发送钉钉告警。
     */
    @Scheduled(fixedDelay = SCAN_INTERVAL_MILLIS)
    public void checkDiskUsageScheduled() {
        try {
            triggerDiskAlertService.checkAndAlertDiskUsage();
        } catch (Exception e) {
            log.warn("checkDiskUsageScheduled,磁盘告警检查失败,Exception={}", e.getMessage(), e);
        }
    }
}
