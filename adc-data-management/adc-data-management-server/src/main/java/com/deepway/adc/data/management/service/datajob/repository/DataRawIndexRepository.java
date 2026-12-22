package com.deepway.adc.data.management.service.datajob.repository;

import com.baomidou.mybatisplus.extension.service.IService;
import com.deepway.adc.data.management.service.datajob.entity.DataRawIndexDO;
import com.deepway.adc.data.management.service.datajob.model.payload.ReportRawDataPayload;

import java.time.LocalDate;
import java.util.Date;
import java.util.List;

/**
 * 源数据索引 Repository
 */
public interface DataRawIndexRepository extends IService<DataRawIndexDO> {

    List<DataRawIndexDO> queryOnlineRawDataByCarIdAndDayAndTimeRange(
            String carIdType, String carId, LocalDate dataDay, Date beforeTime, Date afterTime);

    /**
     * 全量同步 Agent 上报的原始数据索引
     * online: 删除同维度旧记录，插入新记录
     * offline: 将同维度旧记录标记为离线
     */
    boolean fullSyncAgentDataRawIndex(ReportRawDataPayload payload, String agentId);

    /**
     * 将指定 Agent 的所有原始数据标记为离线（磁盘拔除/ Agent 下线）
     */
    boolean agentDataRawIndexOffline(String agentId);
}
