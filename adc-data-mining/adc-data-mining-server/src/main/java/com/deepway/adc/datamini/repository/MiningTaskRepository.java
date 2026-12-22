package com.deepway.adc.datamini.repository;

import com.deepway.adc.datamini.dal.dataobject.MiningTaskDO;
import com.deepway.adc.datamini.dal.mapper.MiningTaskMapper;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.util.List;

/**
 * 挖掘任务 Repository，集中封装任务状态机的 CAS 更新与分页查询。
 * <p>
 * PostgreSQL 无 ON UPDATE CURRENT_TIMESTAMP，所有更新语句在 XML 中显式 SET update_time = NOW()。
 */
@Repository
public class MiningTaskRepository {

    @Resource
    private MiningTaskMapper miningTaskMapper;

    /** 新建任务，回填自增主键。 */
    public int insert(MiningTaskDO miningTask) {
        return miningTaskMapper.insert(miningTask);
    }

    /** 按主键查询任务。 */
    public MiningTaskDO selectById(Long id) {
        return miningTaskMapper.selectById(id);
    }

    /** 按任务编号查询，用于唯一索引碰撞兜底检测。 */
    public MiningTaskDO selectByTaskNo(String taskNo) {
        return miningTaskMapper.selectByTaskNo(taskNo);
    }

    /** 派发 CAS：PENDING → RUNNING，影响行数 0 表示已被其他节点抢占。 */
    public int updateToRunning(Long id) {
        return miningTaskMapper.updateToRunning(id);
    }

    /** 扫描待派发任务，按 update_time 升序公平排队。 */
    public List<MiningTaskDO> selectPendingForDispatch(int limit) {
        return miningTaskMapper.selectPendingForDispatch(limit);
    }

    /** 并发闸门：当前 RUNNING 任务数。 */
    public long countRunning() {
        return miningTaskMapper.countRunning();
    }

    /** 派发成功后清零失败计数。 */
    public int clearDispatchFail(Long id) {
        return miningTaskMapper.clearDispatchFail(id);
    }

    /** 派发失败补偿：置回 PENDING 并累加失败计数。 */
    public int compensateDispatchFail(Long id, String lastError) {
        return miningTaskMapper.compensateDispatchFail(id, lastError);
    }

    /** 派发失败超阈值：置 FAILED。 */
    public int markDispatchFailed(Long id, String lastError) {
        return miningTaskMapper.markDispatchFailed(id, lastError);
    }

    /** 成功收尾 CAS：任务 RUNNING 且轮次匹配才累加命中数。 */
    public int finishSuccess(Long id, int roundNo, long incrementCount) {
        return miningTaskMapper.finishSuccess(id, roundNo, incrementCount);
    }

    /** 失败收尾 CAS：任务 RUNNING 且轮次匹配才置 FAILED。 */
    public int finishFailed(Long id, int roundNo, String lastError) {
        return miningTaskMapper.finishFailed(id, roundNo, lastError);
    }

    /** 重跑 CAS：SUCCESS/FAILED → PENDING，轮次 +1 并清零失败计数与错误。 */
    public int rerun(Long id) {
        return miningTaskMapper.rerun(id);
    }

    /** 扫描每日自动续跑任务，仅取 id 供逐条 rerun CAS。 */
    public List<MiningTaskDO> selectRelativeForDailyRerun(int limit) {
        return miningTaskMapper.selectRelativeForDailyRerun(limit);
    }

    /** 任务分页列表。 */
    public List<MiningTaskDO> selectPage(List<String> statusList, String keyword, String creator, int limit, int offset) {
        return miningTaskMapper.selectPage(statusList, keyword, creator, limit, offset);
    }

    /** 任务分页总数，与 selectPage 同条件不带分页。 */
    public long selectPageCount(List<String> statusList, String keyword, String creator) {
        return miningTaskMapper.selectPageCount(statusList, keyword, creator);
    }

}
