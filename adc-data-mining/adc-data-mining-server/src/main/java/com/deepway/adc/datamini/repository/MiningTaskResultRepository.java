package com.deepway.adc.datamini.repository;

import com.deepway.adc.datamini.dal.mapper.MiningTaskResultMapper;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.util.List;

/**
 * 挖掘任务结果 Repository；结果表只存 clip_no 快照，唯一索引 (task_id, clip_no) 跨轮次去重。
 */
@Repository
public class MiningTaskResultRepository {

    @Resource
    private MiningTaskResultMapper miningTaskResultMapper;

    /** 批量插入并返回真正新增的 clip_no 集合，供增量预览使用。 */
    public List<String> insertIgnoreReturning(Long taskId, int roundNo, List<String> clipNoList) {
        return miningTaskResultMapper.insertIgnoreReturning(taskId, roundNo, clipNoList);
    }

    /** 全量结果 clip_no 分页，按 id 升序稳定翻页。 */
    public List<String> selectClipNosByTask(Long taskId, int limit, int offset) {
        return miningTaskResultMapper.selectClipNosByTask(taskId, limit, offset);
    }

    /** 全量结果总数。 */
    public long countByTask(Long taskId) {
        return miningTaskResultMapper.countByTask(taskId);
    }

    /** 截止指定轮次的累计去重结果 clip_no 分页，按 id 升序稳定翻页。 */
    public List<String> selectClipNosByTaskUpToRound(Long taskId, int roundNo, int limit, int offset) {
        return miningTaskResultMapper.selectClipNosByTaskUpToRound(taskId, roundNo, limit, offset);
    }

    /** 截止指定轮次的累计去重结果总数。 */
    public long countByTaskUpToRound(Long taskId, int roundNo) {
        return miningTaskResultMapper.countByTaskUpToRound(taskId, roundNo);
    }

    /** 收尾校准用：按结果表实际行数重算命中总数。 */
    public long countByTaskForStrict(Long taskId) {
        return miningTaskResultMapper.countByTaskForStrict(taskId);
    }

}
