package com.deepway.adc.data.management.service.viz;

import com.deepway.adc.data.management.dal.dataobject.viz.VizDataDO;

import java.util.List;
import java.util.Map;

/**
 * 可视化数据 Service
 */
public interface VizDataService {

    /**
     * 根据 sourceId 和 type 查询
     *
     * @param sourceId 来源ID
     * @param type 类型
     * @return 可视化数据记录
     */
    VizDataDO getBySourceIdAndType(String sourceId, String type);

    /**
     * 幂等创建可视化数据（sourceId + type 唯一）
     *
     * @param vizData 可视化数据
     * @return 已存在或新创建的记录
     */
    VizDataDO createVizDataIfAbsent(VizDataDO vizData);

    /**
     * 根据 sourceId 列表批量查询，返回 Map<sourceId, List<VizDataDO>>
     *
     * @param sourceIds 来源ID列表
     * @return 按 sourceId 分组的可视化数据 Map
     */
    Map<String, List<VizDataDO>> getBySourceIds(List<String> sourceIds);

}
