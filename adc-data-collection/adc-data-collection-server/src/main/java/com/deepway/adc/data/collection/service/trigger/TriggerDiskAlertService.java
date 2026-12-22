package com.deepway.adc.data.collection.service.trigger;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerVehicleHeartbeatDO;
import com.deepway.adc.data.collection.dal.postgresql.trigger.TriggerVehicleHeartbeatMapper;
import com.deepway.adc.data.collection.enums.trigger.TriggerRedisKeyConstants;
import com.deepway.adc.data.collection.enums.trigger.TriggerVehicleOnlineStatus;
import com.deepway.adc.data.collection.framework.dingtalk.DingTalkRobotService;
import com.deepway.adc.data.collection.framework.trigger.config.TriggerProperties;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;

/**
 * 磁盘使用率告警服务：扫描心跳数据中超阈值的车辆，通过钉钉群机器人发送告警。
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class TriggerDiskAlertService {

    private static final int MAX_ROWS_PER_MESSAGE = 20;

    private static final DateTimeFormatter TIME_FORMATTER = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

    private final TriggerVehicleHeartbeatMapper triggerVehicleHeartbeatMapper;
    private final TriggerProperties triggerProperties;
    private final DingTalkRobotService dingTalkRobotService;
    private final StringRedisTemplate stringRedisTemplate;

    /**
     * 检查磁盘使用率并发送告警通知。
     */
    public void checkAndAlertDiskUsage() {
        TriggerProperties.DiskAlert config = triggerProperties.getDiskAlert();
        if (!config.isEnabled()) {
            return;
        }
        if (!StringUtils.hasText(config.getWebhookUrl())) {
            return;
        }
        Map<String, String> vehicleOwners = config.getVehicleOwners();
        if (vehicleOwners == null || vehicleOwners.isEmpty()) {
            return;
        }

        // 查询在线且主磁盘数据有效的车辆，阈值判断在内存中完成
        List<TriggerVehicleHeartbeatDO> onlineVehicles = triggerVehicleHeartbeatMapper.selectList(
                Wrappers.<TriggerVehicleHeartbeatDO>lambdaQuery()
                        .eq(TriggerVehicleHeartbeatDO::getOnlineStatus, TriggerVehicleOnlineStatus.ONLINE)
                        .gt(TriggerVehicleHeartbeatDO::getMasterDiskTotal, 0)
                        .in(TriggerVehicleHeartbeatDO::getVin, vehicleOwners.keySet()));

        List<TriggerVehicleHeartbeatDO> overThresholdVehicles = new ArrayList<>();
        for (TriggerVehicleHeartbeatDO vehicle : onlineVehicles) {
            double usagePercent = calcMasterDiskUsagePercent(vehicle);
            if (usagePercent >= config.getThresholdPercent()) {
                overThresholdVehicles.add(vehicle);
            }
        }

        if (overThresholdVehicles.isEmpty()) {
            return;
        }

        // 过滤冷却时间内的车辆
        List<TriggerVehicleHeartbeatDO> needAlertVehicles = new ArrayList<>();
        for (TriggerVehicleHeartbeatDO vehicle : overThresholdVehicles) {
            String cooldownKey = TriggerRedisKeyConstants.DISK_ALERT_COOLDOWN + vehicle.getVin();
            Boolean setResult = stringRedisTemplate.opsForValue()
                    .setIfAbsent(cooldownKey, String.valueOf(System.currentTimeMillis()), config.getCooldownSeconds(), TimeUnit.SECONDS);
            if (Boolean.TRUE.equals(setResult)) {
                needAlertVehicles.add(vehicle);
            }
        }

        if (needAlertVehicles.isEmpty()) {
            return;
        }

        // 按责任人分组，每人只收到自己负责的车辆；同一责任人车辆过多时分批发送
        Map<String, List<TriggerVehicleHeartbeatDO>> ownerVehicleMap = groupByOwner(needAlertVehicles);
        for (Map.Entry<String, List<TriggerVehicleHeartbeatDO>> entry : ownerVehicleMap.entrySet()) {
            String ownerMobile = entry.getKey();
            List<TriggerVehicleHeartbeatDO> ownerVehicles = entry.getValue();
            for (int i = 0; i < ownerVehicles.size(); i += MAX_ROWS_PER_MESSAGE) {
                int end = Math.min(i + MAX_ROWS_PER_MESSAGE, ownerVehicles.size());
                List<TriggerVehicleHeartbeatDO> batch = ownerVehicles.subList(i, end);
                String content = buildTextContent(batch, config.getThresholdPercent());
                dingTalkRobotService.sendText(config.getWebhookUrl(), content, Collections.singletonList(ownerMobile));
            }
        }

        log.info("checkAndAlertDiskUsage,磁盘告警发送完成,超阈值车辆数={},实际告警数={},责任人数={}",
                overThresholdVehicles.size(), needAlertVehicles.size(), ownerVehicleMap.size());
    }

    private String buildTextContent(List<TriggerVehicleHeartbeatDO> vehicles, double threshold) {
        StringBuilder sb = new StringBuilder();
        sb.append("磁盘使用率告警\n");

        for (TriggerVehicleHeartbeatDO vehicle : vehicles) {
            double usagePercent = calcMasterDiskUsagePercent(vehicle);
            sb.append(vehicle.getVin()).append(" ")
                    .append(String.format("%.1f%%", usagePercent))
                    .append(" (")
                    .append(formatDiskSize(vehicle.getMasterDiskUsage()))
                    .append(" / ")
                    .append(formatDiskSize(vehicle.getMasterDiskTotal()))
                    .append(")\n");
        }

        sb.append("阈值：").append(String.format("%.1f%%", threshold))
                .append("\n检测时间：").append(LocalDateTime.now().format(TIME_FORMATTER));

        return sb.toString();
    }

    private double calcMasterDiskUsagePercent(TriggerVehicleHeartbeatDO vehicle) {
        Double total = vehicle.getMasterDiskTotal();
        Double usage = vehicle.getMasterDiskUsage();
        if (total == null || total <= 0 || usage == null) {
            return 0.0;
        }
        return usage * 100.0 / total;
    }

    /**
     * 将车端上报的磁盘容量（单位 MB）格式化为易读单位展示。
     * 大于等于 1024 MB 时转换为 GB，否则直接显示 MB。
     */
    private String formatDiskSize(Double megabytes) {
        if (megabytes == null || megabytes <= 0) {
            return "0MB";
        }
        if (megabytes >= 1024) {
            return String.format("%.1fGB", megabytes / 1024.0);
        }
        return String.format("%.1fMB", megabytes);
    }

    /**
     * 按责任人手机号对车辆进行分组；一辆车可能配置多个责任人，会出现在多个分组中。
     */
    private Map<String, List<TriggerVehicleHeartbeatDO>> groupByOwner(List<TriggerVehicleHeartbeatDO> vehicles) {
        Map<String, List<TriggerVehicleHeartbeatDO>> result = new LinkedHashMap<>();
        Map<String, String> vehicleOwners = triggerProperties.getDiskAlert().getVehicleOwners();
        for (TriggerVehicleHeartbeatDO vehicle : vehicles) {
            String owners = vehicleOwners.get(vehicle.getVin());
            if (!StringUtils.hasText(owners)) {
                continue;
            }
            for (String mobile : owners.split(",")) {
                mobile = mobile.trim();
                if (!StringUtils.hasText(mobile)) {
                    continue;
                }
                result.computeIfAbsent(mobile, k -> new ArrayList<>()).add(vehicle);
            }
        }
        return result;
    }
}
