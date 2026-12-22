package com.deepway.adc.datamini.dal.mapper;

import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagHistoryDO;
import com.deepway.adc.datamini.service.dto.tagger.TaggerBackfillHistoryStatsBO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

/**
 * 打标账本历史 Mapper（PostgreSQL clip_tag_history，设计文档 §4.3，append-only 只 INSERT）
 */
@Mapper
public interface TaggerClipTagHistoryMapper {

    /**
     * 入账追加（append-only，每次回调入账 INSERT 一行）
     */
    int insert(TaggerClipTagHistoryDO history);

    /**
     * 回调幂等查重（§5.3：以 (pipeline_run_id, clip_no, tagger_id) 为幂等键，重复回调忽略）
     */
    long countByIdempotency(@Param("pipelineRunId") String pipelineRunId,
                            @Param("clipNo") String clipNo,
                            @Param("taggerId") Long taggerId);

    /**
     * Clip 追溯：某 clip 某 tagger 的全部执行历史（§4.6，时间倒序分页）
     */
    List<TaggerClipTagHistoryDO> selectPageByClip(@Param("clipNo") String clipNo,
                                            @Param("taggerId") Long taggerId,
                                            @Param("limit") int limit,
                                            @Param("offset") int offset);

    /**
     * 执行历史总数（同条件）
     */
    long countByClip(@Param("clipNo") String clipNo,
                     @Param("taggerId") Long taggerId);

    /**
     * Run 反查涉及哪些 clip 的入账事实（§4.6）
     */
    List<TaggerClipTagHistoryDO> selectByRunId(@Param("pipelineRunId") String pipelineRunId);

    /**
     * 作业进度的 history 事实统计（D-04：进度取自 history，不用 gap 当前数/游标估算）：
     * 按 source_task_id 聚合累计尝试数与累计成功数（一行 history = 一次真实执行事实，含重试）。
     */
    TaggerBackfillHistoryStatsBO selectStatsBySourceTaskId(@Param("sourceTaskId") Long sourceTaskId);
}
