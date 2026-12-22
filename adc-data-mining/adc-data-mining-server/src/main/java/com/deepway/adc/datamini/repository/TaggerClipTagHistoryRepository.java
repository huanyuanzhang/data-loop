package com.deepway.adc.datamini.repository;

import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagHistoryDO;
import com.deepway.adc.datamini.dal.mapper.TaggerClipTagHistoryMapper;
import com.deepway.adc.datamini.service.dto.tagger.TaggerBackfillHistoryStatsBO;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.util.List;

/**
 * 打标账本历史 Repository（PostgreSQL clip_tag_history，设计文档 §4.3，append-only 只 INSERT），
 * 集中封装入账追加、回调幂等查重、Clip 追溯分页、Run 反查与作业进度事实统计。
 * <p>
 * 账本是"真相源"（§3.4）：一行 history = 一次真实执行事实（含重试），只追加不改写；
 * 达成/尝试收敛结果落在 clip_tag_status，本表不回写。
 */
@Repository
public class TaggerClipTagHistoryRepository {

    @Resource
    private TaggerClipTagHistoryMapper clipTagHistoryMapper;

    /**
     * 入账追加（append-only，每次回调入账 INSERT 一行）
     */
    public int insert(TaggerClipTagHistoryDO history) {
        return clipTagHistoryMapper.insert(history);
    }

    /**
     * 回调幂等查重（§5.3：以 (pipeline_run_id, clip_no, tagger_id) 为幂等键，重复回调忽略）
     */
    public long countByIdempotency(String pipelineRunId, String clipNo, Long taggerId) {
        return clipTagHistoryMapper.countByIdempotency(pipelineRunId, clipNo, taggerId);
    }

    /**
     * Clip 追溯：某 clip 某 tagger 的全部执行历史（§4.6，时间倒序分页）
     */
    public List<TaggerClipTagHistoryDO> selectPageByClip(String clipNo, Long taggerId, int limit, int offset) {
        return clipTagHistoryMapper.selectPageByClip(clipNo, taggerId, limit, offset);
    }

    /**
     * 执行历史总数（同条件）
     */
    public long countByClip(String clipNo, Long taggerId) {
        return clipTagHistoryMapper.countByClip(clipNo, taggerId);
    }

    /**
     * Run 反查涉及哪些 clip 的入账事实（§4.6）
     */
    public List<TaggerClipTagHistoryDO> selectByRunId(String pipelineRunId) {
        return clipTagHistoryMapper.selectByRunId(pipelineRunId);
    }

    /**
     * 作业进度的 history 事实统计（D-04：进度取自 history，不用 gap 当前数/游标估算）：
     * 按 source_task_id 聚合累计尝试数与累计成功数（一行 history = 一次真实执行事实，含重试）。
     */
    public TaggerBackfillHistoryStatsBO selectStatsBySourceTaskId(Long sourceTaskId) {
        return clipTagHistoryMapper.selectStatsBySourceTaskId(sourceTaskId);
    }
}
