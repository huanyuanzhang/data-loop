package com.deepway.adc.data.management.service.dataset;

import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetLineageRespVO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetLineageDO;

import java.util.List;

/**
 * 数据集血缘关系 Service
 */
public interface DatasetLineageService {

    /**
     * 记录血缘关系（幂等：相同 from/to/relationType 已存在则直接返回已有记录）
     */
    DatasetLineageDO recordLineage(Long fromVersionId, Long toVersionId,
                                   String relationType, String externalRefType,
                                   String externalRefId, String transformConfig);

    /**
     * 查询下游版本的血缘列表
     */
    List<DatasetLineageRespVO> listByToVersionId(Long toVersionId);
}
