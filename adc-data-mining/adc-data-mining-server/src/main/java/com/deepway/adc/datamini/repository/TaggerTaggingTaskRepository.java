package com.deepway.adc.datamini.repository;

import com.deepway.adc.datamini.dal.dataobject.TaggerTaggingTaskDO;
import com.deepway.adc.datamini.dal.mapper.TaggerTaggingTaskMapper;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.util.List;

/**
 * 打标任务主表 Repository（PostgreSQL tagging_task，设计文档 §4.5，P0 仅 REALTIME 行型），
 * 集中封装实例行 / 作业行的状态机 CAS 推进与查询。
 */
@Repository
public class TaggerTaggingTaskRepository {

    @Resource
    private TaggerTaggingTaskMapper taggingTaskMapper;

    /** 插入任务行（REALTIME 实例行：建行即 READY；全局唯一开放实例由部分唯一索引兜底）。 */
    public int insert(TaggerTaggingTaskDO task) {
        return taggingTaskMapper.insert(task);
    }

    /** 按主键查询。 */
    public TaggerTaggingTaskDO selectById(Long id) {
        return taggingTaskMapper.selectById(id);
    }

    /** 当前开放的 REALTIME 攒批实例（全局同时至多一个，status=READY）。 */
    public TaggerTaggingTaskDO selectOpenRealtime() {
        return taggingTaskMapper.selectOpenRealtime();
    }

    /** 状态机 CAS 推进（READY→RUNNING 关窗 / RUNNING→COMPLETED 收尾）；影响行数 0 = 并发竞争失败。 */
    public int updateStatusCas(Long id, String fromStatus, String toStatus) {
        return taggingTaskMapper.updateStatusCas(id, fromStatus, toStatus);
    }

    /** 收尾清点（置终态 + finished_at）。 */
    public int finish(Long id, String fromStatus, String toStatus) {
        return taggingTaskMapper.finish(id, fromStatus, toStatus);
    }

    // ============ 补扫作业行（BACKFILL/RETAG/RETRY）D-04/D-05/D-06 ============

    /** 插入作业行（携带 tagger_id / target_version / rate_limit / trigger_mode，建行即 RUNNING）；target_version 落库后不可修改（D-06）。 */
    public int insertJobTask(TaggerTaggingTaskDO task) {
        return taggingTaskMapper.insertJobTask(task);
    }

    /** 暂停（D-05）：CAS RUNNING → PAUSED，记录 paused_by / paused_at；影响行数 0 = 非 RUNNING。 */
    public int pause(Long id, String pausedBy) {
        return taggingTaskMapper.pause(id, pausedBy);
    }

    /** 恢复（D-05）：CAS PAUSED → RUNNING，保留最近一次暂停留痕（是否暂停以 status 为准）；影响行数 0 = 非 PAUSED。 */
    public int resume(Long id) {
        return taggingTaskMapper.resume(id);
    }

    /** 人工结束（D-05）：CAS PAUSED → CLOSED，记录 end_reason 与 finished_at；影响行数 0 = 非 PAUSED。 */
    public int close(Long id, String endReason) {
        return taggingTaskMapper.close(id, endReason);
    }

    /** 带结束原因收尾（D-06 版本落后终结）：CAS fromStatus → toStatus，落 end_reason 与 finished_at。 */
    public int finishWithReason(Long id, String fromStatus, String toStatus, String endReason) {
        return taggingTaskMapper.finishWithReason(id, fromStatus, toStatus, endReason);
    }

    /** 某 (tagger, target_version) 名下未终结作业行（RUNNING/PAUSED，按 id 升序），用于排队承接判定（D-04）。 */
    public List<TaggerTaggingTaskDO> selectOpenJobs(Long taggerId, String targetVersion) {
        return taggingTaskMapper.selectOpenJobs(taggerId, targetVersion);
    }

    /** 扫描处于 RUNNING 的作业行（补扫调度器巡检推进；按 id 升序取 limit 条）。 */
    public List<TaggerTaggingTaskDO> selectRunningJobs(int limit) {
        return taggingTaskMapper.selectRunningJobs(limit);
    }

    /** 作业行分页列表（管理端补扫任务列表页；固定排除 REALTIME 实例行，创建时间倒序）。 */
    public List<TaggerTaggingTaskDO> selectJobPage(List<String> statuses, Long taggerId, String targetVersion,
                                                   List<String> taskTypes, int limit, int offset) {
        return taggingTaskMapper.selectJobPage(statuses, taggerId, targetVersion, taskTypes, limit, offset);
    }

    /** 作业行分页总数（与 selectJobPage 同条件，不带分页）。 */
    public long selectJobPageCount(List<String> statuses, Long taggerId, String targetVersion,
                                   List<String> taskTypes) {
        return taggingTaskMapper.selectJobPageCount(statuses, taggerId, targetVersion, taskTypes);
    }
}
