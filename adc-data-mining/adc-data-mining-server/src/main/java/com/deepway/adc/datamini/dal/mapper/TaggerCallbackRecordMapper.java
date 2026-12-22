package com.deepway.adc.datamini.dal.mapper;

import com.deepway.adc.datamini.dal.dataobject.TaggerCallbackRecordDO;
import com.deepway.adc.datamini.service.dto.tagger.TaggerCallbackFailSampleBO;
import com.deepway.adc.datamini.service.dto.tagger.TaggerCallbackFailStatBO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

/**
 * 平台打标回调到达记录 Mapper（PostgreSQL tagger_callback_record，
 * 设计文档 doc/tagger-error-notice-design.md，append-only 全量事实）
 */
@Mapper
public interface TaggerCallbackRecordMapper {

    /**
     * 批量到达记录（唯一键 (pipeline_run_id, clip_no, tagger_code) ON CONFLICT DO NOTHING，
     * 吸收 MQ 重投的重复到达；调用方须先按 tagger_code 页内去重）
     */
    int insertIgnoreBatch(@Param("records") List<TaggerCallbackRecordDO> records);

    /**
     * 窗口失败聚合（监控告警唯一入口查询）：近 windowSec 秒 FAILED 行
     * 按 (error_code, tagger) 分组
     */
    List<TaggerCallbackFailStatBO> selectFailedStatsInWindow(@Param("windowSec") int windowSec);

    /**
     * 窗口失败涉及 clip 总数（跨组去重；分组 clipCnt 之和会重复计入多 tagger 失败的 clip）
     */
    long countFailedClipsInWindow(@Param("windowSec") int windowSec);

    /**
     * 窗口失败详情示例：近 windowSec 秒 FAILED 行，每个 (tagger_code, error_code) 取最近的最多
     * sampleLimit 条去重 error_message（供告警在对应分布行下快速确认具体失败内容）
     */
    List<TaggerCallbackFailSampleBO> selectFailedSamplesInWindow(@Param("windowSec") int windowSec,
                                                                 @Param("sampleLimit") int sampleLimit);

    /**
     * 保留期清理：删除 created_at 超过 retentionDays 天的行，单轮上限 limit 条
     */
    int deleteExpired(@Param("retentionDays") int retentionDays, @Param("limit") int limit);

    /**
     * 失败记录分页（运维查询）：exec_status='FAILED'，tagger_code / clip_no 等值过滤，
     * error_message 可选前缀过滤，最新到达在前（id 倒序）
     */
    List<TaggerCallbackRecordDO> selectFailedPage(@Param("taggerCode") String taggerCode,
                                                  @Param("clipNo") String clipNo,
                                                  @Param("errorMessage") String errorMessage,
                                                  @Param("limit") int limit,
                                                  @Param("offset") int offset);

    /**
     * 失败记录总数（过滤口径与 {@link #selectFailedPage} 完全一致）
     */
    long countFailedPage(@Param("taggerCode") String taggerCode,
                         @Param("clipNo") String clipNo,
                         @Param("errorMessage") String errorMessage);
}
