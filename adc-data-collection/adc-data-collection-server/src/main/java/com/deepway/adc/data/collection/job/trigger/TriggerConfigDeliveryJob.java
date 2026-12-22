package com.deepway.adc.data.collection.job.trigger;

import com.deepway.adc.data.collection.framework.trigger.config.TriggerProperties;
import com.deepway.adc.data.collection.service.trigger.TriggerReleaseService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.LocalDateTime;

/**
 * Trigger 配置下发定时任务。
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class TriggerConfigDeliveryJob {

    private final TriggerReleaseService triggerReleaseService;
    private final TriggerProperties triggerProperties;

    /**
     * 标记配置下发超时：已发送但超过指定时间未 ACK 的下发记录更新为 TIMEOUT。
     */
    @Scheduled(fixedDelay = 30000)
    public void markConfigDeliveryTimeoutScheduled() {
        LocalDateTime timeoutBefore = LocalDateTime.now().minusSeconds(triggerProperties.getConfigDeliveryAckTimeoutSeconds());
        int count = triggerReleaseService.markConfigDeliveryTimeouts(timeoutBefore);
        if (count > 0) {
            log.info("markConfigDeliveryTimeoutScheduled,更新 Trigger 配置下发超时状态,count={},timeoutBefore={}", count, timeoutBefore);
        }
    }

    /**
     * 重试配置下发：按每辆车 delivery 上的重试策略重发，发布批次暂停后不再重试。
     */
    @Scheduled(fixedDelay = 5000)
    public void retryConfigDeliveriesScheduled() {
        int count = triggerReleaseService.retryConfigDeliveries();
        if (count > 0) {
            log.info("retryConfigDeliveriesScheduled,重试 Trigger 配置下发完成,count={}", count);
        }
    }


    /**
     * 必达配置下发：无条件扫描每辆车最新的 delivery，对超时且在线的车辆持续重试直到配置应用成功。
     * 不受批次暂停/超时/失败状态约束，同车只保留最新版本的必达。失败（FAILED）状态不重试。
     * 同时清理同车更早的离线超时记录（标记为"已被新配置取代"）。
     */
    @Scheduled(cron = "0 */1 * * * *")
    public void guaranteeConfigDeliveriesScheduled() {
        try {
            int count = triggerReleaseService.guaranteeUnsuccessfulDeliveries();
            if (count > 0) {
                log.info("guaranteeConfigDeliveriesScheduled,必达配置下发完成,count={}", count);
            }
        } catch (Exception e) {
            log.warn("guaranteeConfigDeliveriesScheduled,必达配置下发失败,Exception={}", e.getMessage(), e);
        }
    }
    
    /**
     * 按车型下发纳管新车辆：扫描 RUNNING 状态的 VEHICLE_TYPE 批次，
     * 为心跳表中新增的匹配车辆创建下发记录并启动推进。
     */
    @Scheduled(fixedDelay = 120000)
    public void pickupNewVehiclesScheduled() {
        try {
            triggerReleaseService.pickupNewVehiclesForTypeReleases();
        } catch (Exception e) {
            log.warn("pickupNewVehiclesScheduled,按车型纳管新车辆失败,Exception={}", e.getMessage(), e);
        }
    }
}
