package com.deepway.adc.datamini.repository;

import com.deepway.adc.datamini.dal.dataobject.MiningTaskRoundDO;
import com.deepway.adc.datamini.dal.mapper.MiningTaskRoundMapper;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.util.List;

/**
 * 挖掘任务轮次 Repository，轮次统计的权威源：页级原子累加、心跳与收尾 CAS 都走本表。
 */
@Repository
public class MiningTaskRoundRepository {

    @Resource
    private MiningTaskRoundMapper miningTaskRoundMapper;

    /** 派发时创建轮次行，与派发 CAS 同事务且幂等。 */
    public int insertIgnore(Long taskId, int roundNo) {
        return miningTaskRoundMapper.insertIgnore(taskId, roundNo);
    }

    /** 页级原子累加并刷新心跳；本页零新增也必须调用，否则心跳停滞会被看护误杀。 */
    public int accumulate(Long taskId, int roundNo, long hitDelta, long incrementDelta, String nextCursor) {
        return miningTaskRoundMapper.accumulate(taskId, roundNo, hitDelta, incrementDelta, nextCursor);
    }

    /** 轮次收尾 CAS：RUNNING → SUCCESS，是「只累加一次」的关键抢占点。 */
    public int finishSuccess(Long taskId, int roundNo) {
        return miningTaskRoundMapper.finishSuccess(taskId, roundNo);
    }

    /** 轮次失败收尾：RUNNING → FAILED。 */
    public int finishFailed(Long taskId, int roundNo, String errorMsg) {
        return miningTaskRoundMapper.finishFailed(taskId, roundNo, errorMsg);
    }

    /** 按 (taskId, roundNo) 单行读取。 */
    public MiningTaskRoundDO selectByTaskAndRound(Long taskId, int roundNo) {
        return miningTaskRoundMapper.selectByTaskAndRound(taskId, roundNo);
    }

    /** 最近 N 轮，按轮次倒序，供详情页轮次历史使用。 */
    public List<MiningTaskRoundDO> selectRecentByTaskId(Long taskId, int limit) {
        return miningTaskRoundMapper.selectRecentByTaskId(taskId, limit);
    }

    /** 批量取多任务全部轮次，一次查询避免列表页 N+1。 */
    public List<MiningTaskRoundDO> selectByTaskIds(List<Long> taskIdList) {
        return miningTaskRoundMapper.selectByTaskIds(taskIdList);
    }

    /** 增量预览追加：单条 UPDATE 原子判断长度未超上限才拼接，写满后不再追加。 */
    public int appendPreview(Long taskId, int roundNo, String previewJson, int maxSize) {
        return miningTaskRoundMapper.appendPreview(taskId, roundNo, previewJson, maxSize);
    }

    /** 看护扫描：心跳超时且任务与轮次均为 RUNNING 的轮次。 */
    public List<MiningTaskRoundDO> selectStaleRounds(long staleTimeoutMs) {
        return miningTaskRoundMapper.selectStaleRounds(staleTimeoutMs);
    }

    /** 看护回收：心跳超时的轮次行置 FAILED。 */
    public int markStaleFailed(Long taskId, int roundNo, String errorMsg) {
        return miningTaskRoundMapper.markStaleFailed(taskId, roundNo, errorMsg);
    }

}
