package com.deepway.adc.datamini.dal.mapper;

import com.deepway.adc.datamini.dal.dataobject.MiningTaskDO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

/**
 * 挖掘任务表 Mapper（PostgreSQL，设计文档 3.1）
 * <p>
 * ⚠️ 所有 UPDATE 必须显式 SET update_time = NOW()（PG 无 ON UPDATE CURRENT_TIMESTAMP，H12）。
 */
@Mapper
public interface MiningTaskMapper {

    /**
     * 插入任务（status=PENDING、total_rounds=1 由 service 置好）
     */
    int insert(MiningTaskDO task);

    /**
     * 按主键查询
     */
    MiningTaskDO selectById(@Param("id") Long id);

    /**
     * 按任务编号查询（C2 唯一索引兜底碰撞检测）
     */
    MiningTaskDO selectByTaskNo(@Param("taskNo") String taskNo);

    /**
     * 派发 CAS：PENDING → RUNNING；影响行数 0 表示已被其他节点/上轮派发（防重复派发唯一屏障）
     */
    int updateToRunning(@Param("id") Long id);

    /**
     * 扫描待派发任务（公平排队：ORDER BY update_time ASC，H12）
     */
    List<MiningTaskDO> selectPendingForDispatch(@Param("limit") int limit);

    /**
     * 并发闸门：当前 RUNNING 任务数（C15，派发端限流）
     */
    long countRunning();

    /**
     * 派发成功：清零失败计数（C11）
     */
    int clearDispatchFail(@Param("id") Long id);

    /**
     * 派发失败补偿：置回 PENDING + 失败计数 +1（C11）
     */
    int compensateDispatchFail(@Param("id") Long id, @Param("lastError") String lastError);

    /**
     * 派发失败超阈值：置 FAILED（max-dispatch-fail，C11）
     */
    int markDispatchFailed(@Param("id") Long id, @Param("lastError") String lastError);

    /**
     * 收尾汇总（幂等 CAS：任务 RUNNING 且轮次匹配才累加，4.3）
     */
    int finishSuccess(@Param("id") Long id, @Param("roundNo") int roundNo,
                      @Param("incrementCount") long incrementCount);

    /**
     * 失败收尾（4.3.1）
     */
    int finishFailed(@Param("id") Long id, @Param("roundNo") int roundNo,
                     @Param("lastError") String lastError);

    /**
     * 重跑 CAS：SUCCESS/FAILED → PENDING，轮次 +1，清零失败计数与错误（4.4）
     */
    int rerun(@Param("id") Long id);

    /**
     * 每日自动续跑扫描（H18）：daily_rerun = TRUE（相对时间任务，创建时由服务端派生）且
     * SUCCESS/FAILED 的任务；由调度器逐条 rerun CAS（PENDING/RUNNING 被 WHERE 条件天然跳过）
     */
    List<MiningTaskDO> selectRelativeForDailyRerun(@Param("limit") int limit);

    /**
     * 任务分页列表（6.5）
     */
    List<MiningTaskDO> selectPage(@Param("statuses") List<String> statuses,
                                  @Param("keyword") String keyword,
                                  @Param("creator") String creator,
                                  @Param("limit") int limit,
                                  @Param("offset") int offset);

    /**
     * 任务分页总数（6.5，同条件不带分页）
     */
    long selectPageCount(@Param("statuses") List<String> statuses,
                         @Param("keyword") String keyword,
                         @Param("creator") String creator);
}
