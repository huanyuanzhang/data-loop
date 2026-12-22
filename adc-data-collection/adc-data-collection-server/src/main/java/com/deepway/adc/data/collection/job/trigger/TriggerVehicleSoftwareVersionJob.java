package com.deepway.adc.data.collection.job.trigger;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerVehicleHeartbeatDO;
import com.deepway.adc.data.collection.dal.postgresql.trigger.TriggerVehicleHeartbeatMapper;
import com.deepway.adc.data.collection.service.trigger.TriggerVehicleSoftwareVersionService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.util.CollectionUtils;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * 车辆软件版本定时同步任务：每分钟扫描一次当前所有车的心跳，
 * 从 software_versions 中提取版本号（不含 ADCU1 等域控前缀）并去重记录。
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class TriggerVehicleSoftwareVersionJob {

    private final TriggerVehicleHeartbeatMapper heartbeatMapper;
    private final TriggerVehicleSoftwareVersionService softwareVersionService;

    @Scheduled(cron = "0 */1 * * * *")
    public void syncVehicleSoftwareVersions() {
        try {
            List<TriggerVehicleHeartbeatDO> heartbeats = heartbeatMapper.selectList(
                    Wrappers.<TriggerVehicleHeartbeatDO>lambdaQuery()
                            .select(TriggerVehicleHeartbeatDO::getSoftwareVersions)
                            .isNotNull(TriggerVehicleHeartbeatDO::getSoftwareVersions));
            if (CollectionUtils.isEmpty(heartbeats)) {
                return;
            }
            LocalDateTime now = LocalDateTime.now();
            // 只记录版本号本身（如 V2.9.1.2-26W36-RD），同一车多域控版本各自独立去重
            Set<String> distinctVersions = heartbeats.stream()
                    .map(TriggerVehicleHeartbeatDO::getSoftwareVersions)
                    .map(Map::values)
                    .flatMap(Collection::stream)
                    .filter(Objects::nonNull)
                    .map(Object::toString)
                    .filter(StringUtils::hasText)
                    .collect(Collectors.toSet());
            for (String appVersion : distinctVersions) {
                softwareVersionService.recordIfAbsent(appVersion, now);
            }
            log.debug("syncVehicleSoftwareVersions,同步车辆软件版本完成,count={}", distinctVersions.size());
        } catch (Exception e) {
            log.warn("syncVehicleSoftwareVersions,同步车辆软件版本失败,Exception={}", e.getMessage(), e);
        }
    }

}
