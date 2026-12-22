package com.deepway.adc.datamini.dal.mapper;

import com.deepway.adc.datamini.dal.dataobject.TaggerTaggingTaskDO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

/**
 * 打标任务主表 Mapper（PostgreSQL tagging_task，设计文档 §4.5，P0 仅 REALTIME 行型）
 */
@Mapper
public interface TaggerTaggingTaskMapper {

    /**
     * 插入任务行（REALTIME 实例行：建行即 READY；全局唯一开放实例由部分唯一索引兜底）
     */
    int insert(TaggerTaggingTaskDO task);

    /**
     * 按主键查询
     */
    TaggerTaggingTaskDO selectById(@Param("id") Long id);

    /**
     * 当前开放的 REALTIME 攒批实例（全局同时至多一个，status=READY）
     */
    TaggerTaggingTaskDO selectOpenRealtime();

    /**
     * 状态机 CAS 推进（READY→RUNNING 关窗 / RUNNING→COMPLETED 收尾）；影响行数 0 = 并发竞争失败
     */
    int updateStatusCas(@Param("id") Long id,
                        @Param("fromStatus") String fromStatus,
                        @Param("toStatus") String toStatus);

    /**
     * 收尾清点（置终态 + finished_at）
     */
    int finish(@Param("id") Long id,
               @Param("fromStatus") String fromStatus,
               @Param("toStatus") String toStatus);

    // ============ 补扫作业行（BACKFILL/RETAG/RETRY）D-04/D-05/D-06 ============

    /**
     * 插入作业行（携带 tagger_id / target_version / rate_limit / trigger_mode，建行即 RUNNING）。
     * target_version 落库后不可修改（D-06）。
     */
    int insertJobTask(TaggerTaggingTaskDO task);

    /**
     * 暂停（D-05）：CAS RUNNING → PAUSED，记录 paused_by / paused_at。影响行数 0 = 非 RUNNING。
     */
    int pause(@Param("id") Long id, @Param("pausedBy") String pausedBy);

    /**
     * 恢复（D-05）：CAS PAUSED → RUNNING，保留最近一次暂停留痕（不清空 paused_by / paused_at；是否暂停以 status 为准）。影响行数 0 = 非 PAUSED。
     */
    int resume(@Param("id") Long id);

    /**
     * 人工结束（D-05）：CAS PAUSED → CLOSED，记录 end_reason 与 finished_at。影响行数 0 = 非 PAUSED。
     */
    int close(@Param("id") Long id, @Param("endReason") String endReason);

    /**
     * 带结束原因收尾（D-06 版本落后终结）：CAS fromStatus → toStatus，落 end_reason 与 finished_at。
     */
    int finishWithReason(@Param("id") Long id,
                         @Param("fromStatus") String fromStatus,
                         @Param("toStatus") String toStatus,
                         @Param("endReason") String endReason);

    /**
     * 某 (tagger, target_version) 名下未终结作业行（RUNNING/PAUSED，按 id 升序），用于排队承接判定（D-04）。
     */
    java.util.List<TaggerTaggingTaskDO> selectOpenJobs(@Param("taggerId") Long taggerId,
                                                       @Param("targetVersion") String targetVersion);

    /**
     * 扫描处于 RUNNING 的作业行（补扫调度器巡检推进；按 id 升序取 limit 条）。
     */
    java.util.List<TaggerTaggingTaskDO> selectRunningJobs(@Param("limit") int limit);

    /**
     * 作业行分页列表（管理端补扫任务列表页；固定排除 REALTIME 实例行，创建时间倒序、同序次以 id 兜底）。
     */
    java.util.List<TaggerTaggingTaskDO> selectJobPage(@Param("statuses") java.util.List<String> statuses,
                                                       @Param("taggerId") Long taggerId,
                                                       @Param("targetVersion") String targetVersion,
                                                       @Param("taskTypes") java.util.List<String> taskTypes,
                                                       @Param("limit") int limit,
                                                       @Param("offset") int offset);

    /**
     * 作业行分页总数（与 selectJobPage 同条件，不带分页）。
     */
    long selectJobPageCount(@Param("statuses") java.util.List<String> statuses,
                            @Param("taggerId") Long taggerId,
                            @Param("targetVersion") String targetVersion,
                            @Param("taskTypes") java.util.List<String> taskTypes);
}
