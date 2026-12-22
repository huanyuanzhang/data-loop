package com.deepway.adc.data.management.service.datajob.repository.impl;

import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.deepway.adc.data.management.service.datajob.entity.DataSceneIndexDO;
import com.deepway.adc.data.management.service.datajob.mapper.DataSceneIndexMapper;
import com.deepway.adc.data.management.service.datajob.repository.DataSceneIndexRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.stream.Collectors;

/**
 * 场景数据索引 Repository 实现
 */
@Slf4j
@Repository
public class DataSceneIndexRepositoryImpl extends ServiceImpl<DataSceneIndexMapper, DataSceneIndexDO>
        implements DataSceneIndexRepository {

    @Transactional(rollbackFor = Exception.class)
    @Override
    public void reportBatchSaveOrUpdate(Long jobId, List<DataSceneIndexDO> reportSceneIndexDOList) {
        if (reportSceneIndexDOList == null || reportSceneIndexDOList.isEmpty()) {
            return;
        }
        List<DataSceneIndexDO> existList = this.lambdaQuery()
                .eq(DataSceneIndexDO::getJobId, jobId)
                .list();

        // 找出交集: dataStartTime、dataEndTime 一致，且 dataName 或 dataMd5 至少一个匹配 (都为空则匹配)
        List<Long> toDeleteIds = existList.stream()
                .filter(exist -> reportSceneIndexDOList.stream().anyMatch(report -> matchSceneIndex(exist, report)))
                .map(DataSceneIndexDO::getId)
                .collect(Collectors.toList());

        if (!toDeleteIds.isEmpty()) {
            this.removeByIds(toDeleteIds);
        }
        this.saveBatch(reportSceneIndexDOList);
    }

    private boolean matchSceneIndex(DataSceneIndexDO exist, DataSceneIndexDO report) {
        // dataStartTime 匹配 (都为空视为匹配)
        if (exist.getDataStartTime() != null && report.getDataStartTime() != null
                && !exist.getDataStartTime().equals(report.getDataStartTime())) {
            return false;
        }
        // dataEndTime 匹配
        if (exist.getDataEndTime() != null && report.getDataEndTime() != null
                && !exist.getDataEndTime().equals(report.getDataEndTime())) {
            return false;
        }
        // dataName 或 dataMd5 至少一个匹配 (都为空则匹配)
        boolean nameEmpty = (exist.getDataName() == null || exist.getDataName().isEmpty())
                && (report.getDataName() == null || report.getDataName().isEmpty());
        boolean md5Empty = (exist.getDataMd5() == null || exist.getDataMd5().isEmpty())
                && (report.getDataMd5() == null || report.getDataMd5().isEmpty());
        if (nameEmpty && md5Empty) {
            return true;
        }
        boolean nameMatch = exist.getDataName() != null && exist.getDataName().equals(report.getDataName());
        boolean md5Match = exist.getDataMd5() != null && exist.getDataMd5().equals(report.getDataMd5());
        return nameMatch || md5Match;
    }
}
