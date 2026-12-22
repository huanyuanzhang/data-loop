package com.deepway.adc.data.management.service.trigger;

import com.deepway.adc.data.management.controller.admin.trigger.vo.TriggerDataPageReqVO;
import com.deepway.adc.data.management.controller.admin.trigger.vo.TriggerDataRespVO;
import com.deepway.adc.data.management.dal.dataobject.trigger.TriggerDataDO;
import com.deepway.adc.framework.common.pojo.PageResult;

/**
 * 触发数据文件 Service
 */
public interface TriggerDataService {

    /**
     * 创建触发数据文件
     *
     * @param data 数据文件信息
     * @return 创建后的记录
     */
    TriggerDataDO createData(TriggerDataDO data);


    /**
     * 根据事件ID和文件类型查询记录（包含逻辑删除的记录）
     *
     * @param eventId  事件ID
     * @param dataType 文件类型
     * @return 数据文件信息
     */
    TriggerDataDO getByEventIdAndDataTypeIgnoreDelete(String eventId, String dataType);

    /**
     * 根据ID更新数据记录，忽略逻辑删除过滤（可以更新deleted=1的记录）
     *
     * @param data 数据文件信息
     */
    void updateByIdIgnoreDelete(TriggerDataDO data);

    TriggerDataDO getDataByDataNo(String triggerDataNo);

    void deleteById(Long id);

    /**
     * 分页查询触发数据
     *
     * @param reqVO 分页查询参数
     * @return 分页结果
     */
    PageResult<TriggerDataRespVO> getTriggerDataPage(TriggerDataPageReqVO reqVO);
}
