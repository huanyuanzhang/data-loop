package com.deepway.adc.data.collection.job.trigger;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerVehicleHeartbeatDO;
import com.deepway.adc.data.collection.dal.postgresql.trigger.TriggerVehicleHeartbeatMapper;
import com.deepway.adc.data.collection.enums.trigger.TriggerVehicleOnlineStatus;
import com.deepway.adc.data.collection.service.trigger.TriggerVehicleHeartbeatLogService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.LocalDateTime;
import java.util.List;

/**
 * Trigger 车辆心跳定时任务。
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class TriggerVehicleHeartbeatJob {

    private static final long HEARTBEAT_OFFLINE_SECONDS = 16L;

    /**
     * 离线扫描间隔：5 秒。
     */
    private static final long OFFLINE_SCAN_INTERVAL_MILLIS = 5 * 1000L;

    private final TriggerVehicleHeartbeatMapper triggerVehicleHeartbeatMapper;
    private final TriggerVehicleHeartbeatLogService heartbeatLogService;

    /**
     * 标记离线车辆：超过指定时间未上报心跳的车辆，状态更新为 OFFLINE。
     */
    @Scheduled(fixedDelay = OFFLINE_SCAN_INTERVAL_MILLIS)
    public void markHeartbeatOfflineScheduled() {
        LocalDateTime offlineBefore = LocalDateTime.now().minusSeconds(HEARTBEAT_OFFLINE_SECONDS);
        List<TriggerVehicleHeartbeatDO> offlineVehicles = triggerVehicleHeartbeatMapper.selectList(Wrappers.<TriggerVehicleHeartbeatDO>lambdaQuery()
                .eq(TriggerVehicleHeartbeatDO::getOnlineStatus, TriggerVehicleOnlineStatus.ONLINE)
                .lt(TriggerVehicleHeartbeatDO::getLastHeartbeatTime, offlineBefore));
        if (offlineVehicles.isEmpty()) {
            return;
        }
        int count = 0;
        for (TriggerVehicleHeartbeatDO heartbeat : offlineVehicles) {
            TriggerVehicleHeartbeatDO update = new TriggerVehicleHeartbeatDO();
            update.setOnlineStatus(TriggerVehicleOnlineStatus.OFFLINE);
            int updated = triggerVehicleHeartbeatMapper.update(update, Wrappers.<TriggerVehicleHeartbeatDO>lambdaUpdate()
                    .eq(TriggerVehicleHeartbeatDO::getId, heartbeat.getId())
                    .eq(TriggerVehicleHeartbeatDO::getOnlineStatus, TriggerVehicleOnlineStatus.ONLINE)
                    .lt(TriggerVehicleHeartbeatDO::getLastHeartbeatTime, offlineBefore));
            if (updated > 0) {
                count += updated;
                heartbeatLogService.logOfflineChanged(heartbeat, LocalDateTime.now(), HEARTBEAT_OFFLINE_SECONDS);
            }
        }
        if (count > 0) {
            log.info("markHeartbeatOfflineScheduled,更新 Trigger 车辆离线状态,count={},offlineBefore={}", count, offlineBefore);
        }
    }
}
