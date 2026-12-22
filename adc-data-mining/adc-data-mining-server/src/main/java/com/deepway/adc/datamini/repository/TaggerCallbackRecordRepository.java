package com.deepway.adc.datamini.repository;

import com.deepway.adc.datamini.dal.dataobject.TaggerCallbackRecordDO;
import com.deepway.adc.datamini.dal.mapper.TaggerCallbackRecordMapper;
import com.deepway.adc.datamini.service.dto.tagger.TaggerCallbackFailSampleBO;
import com.deepway.adc.datamini.service.dto.tagger.TaggerCallbackFailStatBO;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.util.List;

/**
 * 平台打标回调到达记录 Repository（PostgreSQL tagger_callback_record，
 * 设计文档 doc/tagger-error-notice-design.md，append-only 全量事实），
 * 集中封装到达批量记录、窗口失败聚合与保留期清理。
 */
@Repository
public class TaggerCallbackRecordRepository {

    @Resource
    private TaggerCallbackRecordMapper callbackRecordMapper;

    /**
     * 批量到达记录（唯一键 ON CONFLICT DO NOTHING，吸收 MQ 重投的重复到达）
     */
    public int insertIgnoreBatch(List<TaggerCallbackRecordDO> records) {
        return callbackRecordMapper.insertIgnoreBatch(records);
    }

    /**
     * 窗口失败聚合（监控告警唯一入口查询）：近 windowSec 秒 FAILED 行
     * 按 (error_code, tagger) 分组
     */
    public List<TaggerCallbackFailStatBO> selectFailedStatsInWindow(int windowSec) {
        return callbackRecordMapper.selectFailedStatsInWindow(windowSec);
    }

    /**
     * 窗口失败涉及 clip 总数（跨组去重）
     */
    public long countFailedClipsInWindow(int windowSec) {
        return callbackRecordMapper.countFailedClipsInWindow(windowSec);
    }

    /**
     * 窗口失败详情示例：每个 (tagger_code, error_code) 最近的最多 sampleLimit 条去重 error_message
     */
    public List<TaggerCallbackFailSampleBO> selectFailedSamplesInWindow(int windowSec, int sampleLimit) {
        return callbackRecordMapper.selectFailedSamplesInWindow(windowSec, sampleLimit);
    }

    /**
     * 保留期清理：删除超过 retentionDays 天的行，单轮上限 limit 条
     */
    public int deleteExpired(int retentionDays, int limit) {
        return callbackRecordMapper.deleteExpired(retentionDays, limit);
    }

    /**
     * 失败记录分页（运维查询）：FAILED 行，tagger_code / clip_no 等值过滤，
     * error_message 前缀过滤，id 倒序
     */
    public List<TaggerCallbackRecordDO> selectFailedPage(String taggerCode, String clipNo, String errorMessage,
                                                         int limit, int offset) {
        return callbackRecordMapper.selectFailedPage(taggerCode, clipNo, errorMessage, limit, offset);
    }

    /**
     * 失败记录总数（过滤口径与 selectFailedPage 一致）
     */
    public long countFailedPage(String taggerCode, String clipNo, String errorMessage) {
        return callbackRecordMapper.countFailedPage(taggerCode, clipNo, errorMessage);
    }
}
