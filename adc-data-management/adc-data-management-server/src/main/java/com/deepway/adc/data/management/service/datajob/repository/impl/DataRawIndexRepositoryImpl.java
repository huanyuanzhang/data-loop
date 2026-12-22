package com.deepway.adc.data.management.service.datajob.repository.impl;

import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.deepway.adc.data.management.service.datajob.constant.BizConstant;
import com.deepway.adc.data.management.service.datajob.entity.DataRawIndexDO;
import com.deepway.adc.data.management.service.datajob.mapper.DataRawIndexMapper;
import com.deepway.adc.data.management.service.datajob.model.payload.ReportRawDataPayload;
import com.deepway.adc.data.management.service.datajob.repository.DataRawIndexRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Date;
import java.util.List;
import java.util.Objects;
import java.util.stream.Collectors;

/**
 * 源数据索引 Repository 实现
 */
@Slf4j
@Repository
public class DataRawIndexRepositoryImpl extends ServiceImpl<DataRawIndexMapper, DataRawIndexDO>
        implements DataRawIndexRepository {

    @Override
    public List<DataRawIndexDO> queryOnlineRawDataByCarIdAndDayAndTimeRange(
            String carIdType, String carId, LocalDate dataDay, Date beforeTime, Date afterTime) {
        return lambdaQuery()
                .eq(DataRawIndexDO::getCarIdType, carIdType)
                .eq(DataRawIndexDO::getCarId, carId)
                .eq(DataRawIndexDO::getDataDay, dataDay)
                .le(DataRawIndexDO::getDataTime, beforeTime)
                .ge(DataRawIndexDO::getDataEndTime, afterTime)
                .eq(DataRawIndexDO::getStatus, BizConstant.DataRawIndex.STATUS_ONLINE)
                .list();
    }

    @Transactional(rollbackFor = Exception.class)
    @Override
    public boolean fullSyncAgentDataRawIndex(ReportRawDataPayload payload, String agentId) {
        // 锁定同维度旧记录
        List<DataRawIndexDO> oldRawDataList = this.lambdaQuery()
                .eq(DataRawIndexDO::getLocationType, BizConstant.DataRawIndex.Location_Type_EDGE)
                .eq(DataRawIndexDO::getLocationAgent, agentId)
//                .eq(DataRawIndexDO::getDataPath, payload.getDataPath())
                .eq(DataRawIndexDO::getDataDay, payload.getDataDay())
                .eq(DataRawIndexDO::getCarIdType, payload.getCarIdType())
                .eq(DataRawIndexDO::getCarId, payload.getCarId())
                .eq(DataRawIndexDO::getDataTime, payload.getStartTime())
                .eq(Objects.nonNull(payload.getEndTime()), DataRawIndexDO::getDataEndTime, payload.getEndTime())
                .list();

        boolean isOnline = "online".equals(payload.getDiskStatus());

        if (isOnline) {
            // 删除旧记录
            if (!oldRawDataList.isEmpty()) {
                log.info("fullSyncAgentDataRawIndex remove old records: {}", oldRawDataList.size());
                this.removeByIds(oldRawDataList.stream().map(DataRawIndexDO::getId).collect(Collectors.toList()));
            }
            // 插入新记录
            if (payload.getRawDatas() != null && !payload.getRawDatas().isEmpty()) {
                String locationPrefix = payload.getDataDay().format(DateTimeFormatter.ofPattern("yyMMdd"))
                        + "/" + payload.getCarId() + "/";
                List<DataRawIndexDO> onlineList = payload.getRawDatas().stream().map(item -> {
                    DataRawIndexDO indexDO = DataRawIndexDO.builder()
                            .carIdType(payload.getCarIdType())
                            .carId(payload.getCarId())
                            .dataDay(payload.getDataDay())
                            .dataTime(item.getStartTime() != null ? item.getStartTime() : payload.getStartTime())
                            .dataEndTime(item.getEndTime() != null ? item.getEndTime() : payload.getEndTime())
                            .locationType(BizConstant.DataRawIndex.Location_Type_EDGE)
                            .locationAgent(agentId)
                            .diskMountPath(payload.getDiskMountPath())
                            .dataPath(payload.getDataPath())
                            .location(locationPrefix)
                            .dataSize(item.getDataSize())
                            .dataType(item.getDataType())
                            .dataName(item.getDataName())
                            .dataExt(item.getDataExt())
                            .dataMd5(item.getDataMd5())
                            .dataSoftVersion(item.getDataSoftVersion())
                            .status(BizConstant.DataRawIndex.STATUS_ONLINE)
                            .lastSyncTime(new Date())
                            .build();
                    return indexDO;
                }).collect(Collectors.toList());
                log.info("fullSyncAgentDataRawIndex saveBatch online records: {}", onlineList.size());
                return this.saveBatch(onlineList);
            }
            return true;
        } else {
            // 离线：按 agentId + dataPath + 车号 + dataDay 精准标记离线，避免误伤其他 Agent/磁盘上的同维度数据
            boolean updated = this.lambdaUpdate()
                    .set(DataRawIndexDO::getStatus, BizConstant.DataRawIndex.STATUS_OFFLINE)
                    .eq(DataRawIndexDO::getLocationType, BizConstant.DataRawIndex.Location_Type_EDGE)
                    .eq(DataRawIndexDO::getLocationAgent, agentId)
                    .eq(DataRawIndexDO::getDataPath, payload.getDataPath())
                    .eq(DataRawIndexDO::getDataDay, payload.getDataDay())
                    .eq(DataRawIndexDO::getCarId, payload.getCarId())
                    .update();
            log.info("fullSyncAgentDataRawIndex offline by agentId+dataPath+carId+dataDay, agentId={}, dataPath={}, carId={}, dataDay={}, updated={}", agentId, payload.getDataPath(), payload.getCarId(), payload.getDataDay(), updated);
            return true;
        }
    }

    @Transactional(rollbackFor = Exception.class)
    @Override
    public boolean agentDataRawIndexOffline(String agentId) {
        return this.lambdaUpdate()
                .set(DataRawIndexDO::getStatus, BizConstant.DataRawIndex.STATUS_OFFLINE)
                .eq(DataRawIndexDO::getLocationType, BizConstant.DataRawIndex.Location_Type_EDGE)
                .eq(DataRawIndexDO::getLocationAgent, agentId)
                .update();
    }
}
