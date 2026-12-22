package com.deepway.adc.data.management.service.datajob.help;

import cn.hutool.core.date.DateUtil;
import cn.hutool.core.date.LocalDateTimeUtil;
import com.deepway.adc.data.management.service.datajob.constant.BizConstant;
import com.deepway.adc.data.management.service.datajob.entity.DataJobDO;
import com.deepway.adc.data.management.service.datajob.entity.DataRawIndexDO;

import java.util.*;
import java.util.stream.Collectors;

/**
 * 作业辅助工具
 */
public class JobHelp {

    /**
     * 按 locationType+locationAgent 分组源数据
     */
    public static List<DataRawBatch> groupByDistribute(List<DataRawIndexDO> rawDataList, String rawDataPattern) {
        if (rawDataList == null) {
            return Collections.emptyList();
        }
        Map<String, DataRawBatch> grouped = new HashMap<>();
        for (DataRawIndexDO data : rawDataList) {
            String locationType = data.getLocationType();
            String locationAgent = data.getLocationAgent();
            Date rawStartTime = data.getDataTime();
            Date rawEndTime = data.getDataEndTime();

            String location = locationType + "." + locationAgent;

            grouped.computeIfAbsent(location, key -> {
                DataRawBatch batch = new DataRawBatch();
                batch.setLocationType(locationType);
                batch.setLocationAgent(locationAgent);
                batch.setLocation(key);
                batch.setRawStartTime(rawStartTime);
                batch.setRawEndTime(rawEndTime);
                batch.setDataRawIndexDOS(new ArrayList<>());
                return batch;
            }).getDataRawIndexDOS().add(data);
        }
        return grouped.values().stream()
                .sorted(Comparator.comparing(DataRawBatch::getLocation))
                .collect(Collectors.toList());
    }

    /**
     * 过滤已分发的批次：同一个请求下，同一台 Agent 只生成一次作业。
     */
    public static List<DataRawBatch> filterDistributed(List<DataRawBatch> rawDataList, List<DataJobDO> existJobList) {
        if (existJobList == null || existJobList.isEmpty()) {
            return rawDataList;
        }
        Set<String> existAgentIds = existJobList.stream()
                .map(DataJobDO::getLocationAgent)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());
        return rawDataList.stream()
                .filter(batch -> !existAgentIds.contains(batch.getLocationAgent()))
                .collect(Collectors.toList());
    }
}
