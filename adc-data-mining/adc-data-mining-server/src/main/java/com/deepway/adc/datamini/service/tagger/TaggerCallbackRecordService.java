package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.controller.vo.tagger.TaggerCallbackRecordPageRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerCallbackRecordRespVO;
import com.deepway.adc.datamini.dal.dataobject.TaggerCallbackRecordDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerDO;
import com.deepway.adc.datamini.enums.TaggerErrorCodeEnum;
import com.deepway.adc.datamini.enums.TaggerExecStatusEnum;
import com.deepway.adc.datamini.mq.message.PipelineCallbackMessage;
import com.deepway.adc.datamini.repository.TaggerCallbackRecordRepository;
import com.deepway.adc.datamini.repository.TaggerRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * 平台打标回调到达记录服务（设计文档 doc/tagger-error-notice-design.md）：
 * 消费者入口在路由（正常入账 / pending_event 隔离 / MQ 重试）之前调用，
 * 到达即记全量事实——失败、未登记 tagger、手动 run 一律记录，不做入账过滤。
 * <p>
 * 与账本（history/status/gap）完全解耦：本服务不读不写任何业务状态表；
 * 归一口径复用 {@link PipelineCallbackService} 的 fail-closed 判定，不复制逻辑。
 * 唯一键 (pipeline_run_id, clip_no, tagger_code) ON CONFLICT DO NOTHING 吸收 MQ 重投。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class TaggerCallbackRecordService {

    /** error_message 留证截断长度（列宽 VARCHAR(1024)） */
    private static final int ERROR_MESSAGE_MAX_LENGTH = 1024;

    /** 分页单页上限 */
    private static final int MAX_PAGE_SIZE = 200;

    private final TaggerCallbackRecordRepository callbackRecordRepository;
    private final TaggerRepository taggerRepository;

    /**
     * 到达记录（独立事务）：逐 results[] 展开 / item 失败走 buildItemFailedResults 兜底，
     * 归一 exec_status、error_code 后批量插入；无 results 且无 inputs.taggers 时
     * 记一行 tagger_code='' 哨兵行（PG 唯一约束对 NULL 不去重）。
     */
    @Transactional(rollbackFor = Exception.class)
    public void record(PipelineCallbackMessage msg) {
        List<PipelineCallbackMessage.TaggerResult> results = msg.getResults();
        if (results == null || results.isEmpty()) {
            results = PipelineCallbackService.buildItemFailedResults(msg);
        }
        if (results.isEmpty()) {
            callbackRecordRepository.insertIgnoreBatch(List.of(buildSentinelRecord(msg)));
            return;
        }
        // 页内按 tagger_code 去重（同消息重复 result 行会触发唯一键冲突，先去重再批量定位）
        Map<String, PipelineCallbackMessage.TaggerResult> distinct = new LinkedHashMap<>();
        for (PipelineCallbackMessage.TaggerResult result : results) {
            distinct.putIfAbsent(normalizeCode(result.getTagger()), result);
        }
        Map<String, Long> taggerIds = resolveTaggerIds(distinct.keySet());
        List<TaggerCallbackRecordDO> records = new ArrayList<>(distinct.size());
        for (Map.Entry<String, PipelineCallbackMessage.TaggerResult> entry : distinct.entrySet()) {
            records.add(buildRecord(msg, entry.getKey(), entry.getValue(), taggerIds.get(entry.getKey())));
        }
        callbackRecordRepository.insertIgnoreBatch(records);
    }

    /**
     * 失败记录分页（运维查询）：固定 exec_status='FAILED'，tagger_code / clip_no 等值过滤，
     * error_message 可选前缀过滤（空白视为不过滤）；pageNo 小于 1 收敛为首页，
     * pageSize 收敛到 [1, 200]。
     */
    public TaggerCallbackRecordPageRespVO pageFailedRecords(String taggerCode, String clipNo, String errorMessage,
                                                            int pageNo, int pageSize) {
        String taggerCodePrefix = normalizeFilter(taggerCode);
        String clipNoPrefix = normalizeFilter(clipNo);
        String errorMessagePrefix = normalizeFilter(errorMessage);
        int size = Math.min(Math.max(pageSize, 1), MAX_PAGE_SIZE);
        int offset = Math.max(pageNo - 1, 0) * size;
        List<TaggerCallbackRecordDO> records = callbackRecordRepository.selectFailedPage(
                taggerCodePrefix, clipNoPrefix, errorMessagePrefix, size, offset);
        long total = callbackRecordRepository.countFailedPage(taggerCodePrefix, clipNoPrefix, errorMessagePrefix);
        TaggerCallbackRecordPageRespVO result = new TaggerCallbackRecordPageRespVO();
        result.setTotal(total);
        result.setRows(records.stream().map(TaggerCallbackRecordService::toRespVO).collect(Collectors.toList()));
        return result;
    }

    /** 过滤值归一：null / 空白不下推（避免 LIKE '%%' 全表条件），其余去首尾空白 */
    private static String normalizeFilter(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private static TaggerCallbackRecordRespVO toRespVO(TaggerCallbackRecordDO record) {
        TaggerCallbackRecordRespVO vo = new TaggerCallbackRecordRespVO();
        vo.setId(record.getId());
        vo.setPipelineId(record.getPipelineId());
        vo.setPipelineRunId(record.getPipelineRunId());
        vo.setClipNo(record.getClipNo());
        vo.setTaggerCode(record.getTaggerCode());
        vo.setTaggerId(record.getTaggerId());
        vo.setResultStatus(record.getResultStatus());
        vo.setExecStatus(record.getExecStatus());
        vo.setErrorCode(record.getErrorCode());
        vo.setErrorMessage(record.getErrorMessage());
        vo.setActualVersion(record.getActualVersion());
        vo.setCreatedAt(record.getCreatedAt());
        return vo;
    }

    /** 无 results 且无 inputs.taggers 的兜底哨兵行：item 级失败原文留证，tagger_code='' */
    private static TaggerCallbackRecordDO buildSentinelRecord(PipelineCallbackMessage msg) {
        TaggerCallbackRecordDO record = new TaggerCallbackRecordDO();
        record.setPipelineId(msg.getPipelineId());
        record.setPipelineRunId(msg.getPipelineRunId());
        record.setClipNo(msg.getClipNo());
        record.setTaggerCode("");
        record.setResultStatus(msg.getStatus());
        record.setExecStatus(TaggerExecStatusEnum.FAILED.name());
        record.setErrorCode(TaggerErrorCodeEnum.OTHER.name());
        record.setErrorMessage(truncate(msg.getErrorMessage()));
        return record;
    }

    private static TaggerCallbackRecordDO buildRecord(PipelineCallbackMessage msg, String taggerCode,
                                                      PipelineCallbackMessage.TaggerResult result, Long taggerId) {
        boolean success = PipelineCallbackService.isPlatformSuccess(result.getStatus());
        TaggerErrorCodeEnum errorCode = success ? null : PipelineCallbackService.resolveErrorCode(result.getError());
        // EMPTY_SESSION 视同成功（对齐消费侧 classify）：未输出任何标签结果，非异常报错，不计入失败监控；
        // error_code / error_message 仍留证。ALREADY_TAGGED 不在此列，仍记平台原始失败结论
        if (errorCode == TaggerErrorCodeEnum.EMPTY_SESSION) {
            success = true;
        }
        TaggerCallbackRecordDO record = new TaggerCallbackRecordDO();
        record.setPipelineId(msg.getPipelineId());
        record.setPipelineRunId(msg.getPipelineRunId());
        record.setClipNo(msg.getClipNo());
        record.setTaggerCode(taggerCode);
        record.setTaggerId(taggerId);
        record.setResultStatus(result.getStatus());
        record.setExecStatus(success ? TaggerExecStatusEnum.SUCCESS.name() : TaggerExecStatusEnum.FAILED.name());
        record.setErrorCode(errorCode == null ? null : errorCode.name());
        record.setErrorMessage(truncate(result.getError()));
        record.setActualVersion(result.getTaggerVersion());
        return record;
    }

    /** 按去重后的 tagger_code 批量定位（未登记为 NULL，不告警不阻断） */
    private Map<String, Long> resolveTaggerIds(Iterable<String> codes) {
        List<String> codeList = new ArrayList<>();
        for (String code : codes) {
            if (!code.isEmpty()) {
                codeList.add(code);
            }
        }
        Map<String, Long> ids = new LinkedHashMap<>();
        if (codeList.isEmpty()) {
            return ids;
        }
        for (TaggerDO tagger : taggerRepository.selectByCodes(codeList)) {
            ids.put(tagger.getTaggerCode(), tagger.getId());
        }
        return ids;
    }

    /** tagger_code 归一：null / 空白归 '' 哨兵值（与唯一键约束对齐） */
    private static String normalizeCode(String taggerCode) {
        if (taggerCode == null) {
            return "";
        }
        String trimmed = taggerCode.trim();
        return trimmed.isEmpty() ? "" : trimmed;
    }

    private static String truncate(String value) {
        if (value == null) {
            return null;
        }
        return value.length() <= ERROR_MESSAGE_MAX_LENGTH ? value
                : value.substring(0, ERROR_MESSAGE_MAX_LENGTH);
    }
}
