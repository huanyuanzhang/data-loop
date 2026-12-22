package com.deepway.adc.data.management.service.datajob.repository;

import com.baomidou.mybatisplus.extension.service.IService;
import com.deepway.adc.data.management.service.datajob.entity.DataSceneIndexDO;

import java.util.List;

/**
 * 场景数据索引 Repository
 */
public interface DataSceneIndexRepository extends IService<DataSceneIndexDO> {

    /**
     * 批量保存或更新场景数据索引
     * 匹配维度: jobId + dataStartTime/dataEndTime + dataName/dataMd5
     * 匹配到的旧记录先删除，再批量插入新记录
     */
    void reportBatchSaveOrUpdate(Long jobId, List<DataSceneIndexDO> dataSceneIndexDOList);
}
