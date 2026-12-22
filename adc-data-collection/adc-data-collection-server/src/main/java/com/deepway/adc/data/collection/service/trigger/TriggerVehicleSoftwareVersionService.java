package com.deepway.adc.data.collection.service.trigger;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerVehicleSoftwareVersionDO;
import com.deepway.adc.data.collection.dal.postgresql.trigger.TriggerVehicleSoftwareVersionMapper;
import com.deepway.adc.data.collection.enums.trigger.TriggerConstants;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 车辆软件版本去重记录服务：只记录出现过的 app_version，不关注具体车辆。
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class TriggerVehicleSoftwareVersionService {

    private final TriggerVehicleSoftwareVersionMapper softwareVersionMapper;

    /**
     * 根据 app_version 记录出现过的软件版本（去重）。
     */
    public void recordIfAbsent(String appVersion, LocalDateTime reportTime) {
        if (!StringUtils.hasText(appVersion)) {
            return;
        }
        Long count = softwareVersionMapper.selectCount(
                Wrappers.<TriggerVehicleSoftwareVersionDO>lambdaQuery()
                        .eq(TriggerVehicleSoftwareVersionDO::getAppVersion, appVersion));
        if (count != null && count > 0) {
            return;
        }
        TriggerVehicleSoftwareVersionDO data = TriggerVehicleSoftwareVersionDO.builder()
                .appVersion(appVersion)
                .firstReportTime(reportTime)
                .tenantId(TriggerConstants.DEFAULT_TENANT_ID)
                .build();
        try {
            softwareVersionMapper.insert(data);
        } catch (DuplicateKeyException e) {
            // 并发写入同一版本时忽略重复，以唯一索引为准
            log.debug("车辆软件版本已存在,appVersion={}", appVersion);
        }
    }

    /**
     * 查询所有出现过的软件版本列表，按版本号倒序返回。
     */
    public List<String> listSoftwareVersions() {
        return softwareVersionMapper.selectObjs(
                        Wrappers.<TriggerVehicleSoftwareVersionDO>lambdaQuery()
                                .select(TriggerVehicleSoftwareVersionDO::getAppVersion)
                                .orderByDesc(TriggerVehicleSoftwareVersionDO::getAppVersion))
                .stream()
                .filter(o -> o instanceof String s && StringUtils.hasText(s))
                .map(o -> (String) o)
                .toList();
    }

}
