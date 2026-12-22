package com.deepway.adc.data.management.service.dataset;

import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetLineageRespVO;
import com.deepway.adc.data.management.convert.DatasetConvert;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetLineageDO;
import com.deepway.adc.data.management.dal.mysql.dataset.DatasetLineageMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

/**
 * 数据集血缘关系 Service 实现
 */
@Service
@Slf4j
@RequiredArgsConstructor
public class DatasetLineageServiceImpl implements DatasetLineageService {

    private final DatasetLineageMapper datasetLineageMapper;

    @Override
    @Transactional(rollbackFor = Exception.class)
    public DatasetLineageDO recordLineage(Long fromVersionId, Long toVersionId,
                                         String relationType, String externalRefType,
                                         String externalRefId, String transformConfig) {
        if (fromVersionId == null || toVersionId == null) {
            throw new IllegalArgumentException("fromVersionId / toVersionId 不能为空");
        }
        // 幂等：先查重
        DatasetLineageDO exists = datasetLineageMapper.selectByFromAndTo(
                fromVersionId, toVersionId, relationType);
        if (exists != null) {
            log.info("[recordLineage][血缘已存在 id={}, from={}, to={}, type={}]",
                    exists.getId(), fromVersionId, toVersionId, relationType);
            return exists;
        }
        DatasetLineageDO lineage = new DatasetLineageDO();
        lineage.setFromVersionId(fromVersionId);
        lineage.setToVersionId(toVersionId);
        lineage.setRelationType(relationType);
        lineage.setExternalRefType(externalRefType);
        lineage.setExternalRefId(externalRefId);
        lineage.setTransformConfig(transformConfig);
        try {
            datasetLineageMapper.insert(lineage);
        } catch (DuplicateKeyException e) {
            // 并发插入冲突，回查
            exists = datasetLineageMapper.selectByFromAndTo(
                    fromVersionId, toVersionId, relationType);
            if (exists != null) {
                return exists;
            }
            throw e;
        }
        log.info("[recordLineage][写入血缘 id={}, from={}, to={}, type={}]",
                lineage.getId(), fromVersionId, toVersionId, relationType);
        return lineage;
    }

    @Override
    public List<DatasetLineageRespVO> listByToVersionId(Long toVersionId) {
        List<DatasetLineageDO> list = datasetLineageMapper.selectListByToVersionId(toVersionId);
        return DatasetConvert.INSTANCE.convertLineageList(list);
    }
}
