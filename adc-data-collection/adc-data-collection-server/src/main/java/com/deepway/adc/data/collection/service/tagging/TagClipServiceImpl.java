package com.deepway.adc.data.collection.service.tagging;

import com.alibaba.fastjson.JSON;
import com.deepway.adc.data.collection.service.dto.tagging.TagClipBatchMatchReqDTO;
import com.deepway.adc.data.collection.service.dto.tagging.TagClipBatchMatchRespDTO;
import com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants;
import com.deepway.adc.data.collection.repository.query.tagging.TagClipBatchMatchQuery;
import com.deepway.adc.data.collection.service.tagging.support.TagClipBatchTaskManager;
import com.deepway.adc.data.collection.service.tagging.support.TagClipMatchLockManager;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagClipDetailRespVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagClipPageReqVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagClipRematchRespVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagClipResultRespVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagClipRespVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagClipStatusCountRespVO;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagClipDO;
import com.deepway.adc.data.collection.enums.tagging.TagClipMatchStatusEnum;
import com.deepway.adc.data.collection.enums.tagging.TagMatchTriggerEnum;
import com.deepway.adc.data.collection.mq.message.tagging.ClipStandardizeCallbackMessage;
import com.deepway.adc.data.collection.repository.query.tagging.TagClipQuery;
import com.deepway.adc.data.collection.repository.tagging.TagClipRepository;
import com.deepway.adc.data.collection.service.dto.tagging.ClipMatchResultDTO;
import com.deepway.adc.data.collection.service.tagging.support.ClipMatchEngine;
import com.deepway.adc.data.collection.service.tagging.support.ClipNoParser;
import com.deepway.adc.data.collection.service.tagging.support.TagResultRpcManager;
import com.deepway.adc.data.collection.service.trigger.TriggerOperatorResolver;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.common.exception.ServiceException;
import com.deepway.adc.framework.common.util.json.JsonUtils;
import com.deepway.adc.framework.common.util.object.BeanUtils;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.validation.annotation.Validated;

import java.util.ArrayList;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;

import static com.deepway.adc.data.collection.enums.tagging.TagClipMatchPolicyEnum.BATCH_SIZE;
import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_CLIP_REMATCH_BATCH_TOO_LARGE;
import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_CLIP_NOT_EXISTS;
import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;

/**
 * CLIP 台账 Service 实现。
 */
@Service
@Validated
@Slf4j
public class TagClipServiceImpl implements TagClipService {

    /** 单次手动重匹配上限。 */
    private static final int MAX_REMATCH_BATCH = 200;
    /** MQ / 系统链路无登录用户，台账审计列写死系统标识，避免 NOT NULL 违约。 */
    private static final String SYSTEM_OPERATOR = "system";
    private static final ZoneId BUSINESS_ZONE_ID = ZoneId.of("Asia/Shanghai");

    @Resource
    private TagClipRepository tagClipRepository;
    @Resource
    private ClipMatchEngine clipMatchEngine;
    @Resource
    private TagResultRpcManager tagResultRpcManager;
    @Resource
    private TagClipMatchLockManager tagClipMatchLockManager;
    @Resource
    private TagClipBatchTaskManager tagClipBatchTaskManager;
    @Resource
    private TriggerOperatorResolver triggerOperatorResolver;

    @Override
    public void handleClipCallback(String rawBody,String msgId) {
        ClipStandardizeCallbackMessage message = JsonUtils.parseObject(rawBody, ClipStandardizeCallbackMessage.class);
        if (message == null) {
            log.error("[handleClipCallback] 消息体解析为空，丢弃，bodyLength={}", rawBody == null ? 0 : rawBody.length());
            return;
        }
        if (!ClipStandardizeCallbackMessage.STATUS_SUCCEEDED.equals(message.getStatus())) {
            log.info("[handleClipCallback] 非成功状态，跳过，itemKey={}, status={}, errorMessage={}", message.getItemKey(), message.getStatus(), message.getErrorMessage());
            return;
        }
        String clipNo = resolveClipNo(message);
        if (clipNo == null) {
            return;
        }
        ClipNoParser.ClipNoMeta meta;
        try {
            meta = ClipNoParser.parse(clipNo);
        } catch (ClipNoParser.ClipNoParseException e) {
            log.error("[handleClipCallback] clip_no 解析失败，丢弃不重试，clipNo={}, reason={}", clipNo, e.getMessage());
            return;
        }
        tagClipMatchLockManager.execute(clipNo, () -> {
            handleResolvedCallback(message, msgId, clipNo, meta);
            return null;
        });
    }

    /** 锁覆盖查重、插入及匹配写入，避免同一 CLIP 的消息与人工重跑交错。 */
    private void handleResolvedCallback(ClipStandardizeCallbackMessage message, String msgId, String clipNo, ClipNoParser.ClipNoMeta meta) {
        String clipSource = nullToEmpty(message.getPipelineName());
        TagClipDO clip = tagClipRepository.selectByClipId(clipNo);
        if (clip != null) {
            Integer status = clip.getMatchStatus();
            if (TagClipMatchStatusEnum.MATCHED.getCode().equals(status) || TagClipMatchStatusEnum.NO_HIT.getCode().equals(status)) {
                log.info("[handleClipCallback] CLIP 已处理过，幂等跳过，clipId={}, matchStatus={}", clipNo, status);
                return;
            }
            clip.setMsgBody(JSON.toJSONString(message));
            clip.setReceiveTime(System.currentTimeMillis());
            clip.setClipSource(clipSource);
            clip.setMsgId(msgId);
            log.info("[handleClipCallback] CLIP 台账已存在且未成功，重跑匹配，clipId={}, oldStatus={}", clipNo, status);
        } else {
            clip = new TagClipDO();
            clip.setClipId(clipNo);
            clip.setVehicleNo(meta.vehicleNo());
            clip.setBizDate(meta.bizDate());
            clip.setStartTime(meta.startTime());
            clip.setEndTime(meta.endTime());
            clip.setDurationMs(meta.endTime() - meta.startTime());
            clip.setClipSource(clipSource);
            clip.setMsgId(msgId);
            clip.setMsgBody(JSON.toJSONString(message));
            clip.setReceiveTime(System.currentTimeMillis());
            clip.setMatchStatus(TagClipMatchStatusEnum.PENDING.getCode());
            clip.setMatchTagCount(0);
            clip.setMatchError("");
            clip.setCreator(SYSTEM_OPERATOR);
            clip.setUpdater(SYSTEM_OPERATOR);
            tagClipRepository.insert(clip);
            log.info("[handleClipCallback] CLIP 台账已落库，clipId={}, vehicleNo={}, bizDate={}, start={}, end={}, durationMs={}, clipSource={}, msgId={}", clipNo, meta.vehicleNo(), meta.bizDate(), meta.startTime(), meta.endTime(), clip.getDurationMs(), clipSource, msgId);
        }
        matchAndWriteLocked(clip, TagMatchTriggerEnum.CLIP_ARRIVED, null, null);
    }

    /**
     * 取 CLIP 全名：以顶层 item_key 为准，与 inputs.clip_no / outputs.clip_no 交叉校验。
     * 三处名字正常应完全一致；全缺或任一冲突都判永久性错误，返回 null 由调用方丢弃，绝不静默取其一。
     */
    private String resolveClipNo(ClipStandardizeCallbackMessage message) {
        String itemKey = message.getItemKey();
        String inputsClipNo = message.getInputs() == null ? null : message.getInputs().getClipNo();
        String outputsClipNo = message.getOutputs() == null ? null : message.getOutputs().getClipNo();

        String clipNo = isPresent(itemKey) ? itemKey : (isPresent(inputsClipNo) ? inputsClipNo : outputsClipNo);
        if (!isPresent(clipNo)) {
            log.error("[handleClipCallback] 消息缺少 CLIP 名（item_key / inputs.clip_no / outputs.clip_no 均空），丢弃，messageKey={}", message.getMessageKey());
            return null;
        }
        if ((isPresent(itemKey) && !itemKey.equals(clipNo)) || (isPresent(inputsClipNo) && !inputsClipNo.equals(clipNo)) || (isPresent(outputsClipNo) && !outputsClipNo.equals(clipNo))) {
            log.error("[handleClipCallback] CLIP 名冲突，itemKey={}, inputsClipNo={}, outputsClipNo={}，丢弃不重试", itemKey, inputsClipNo, outputsClipNo);
            return null;
        }
        return clipNo;
    }

    @Override
    public PageResult<TagClipRespVO> getClipPage(TagClipPageReqVO reqVO) {
        TagClipQuery query = BeanUtils.toBean(reqVO, TagClipQuery.class);
        PageResult<TagClipDO> pageResult = tagClipRepository.selectPage(query);
        return BeanUtils.toBean(pageResult, TagClipRespVO.class);
    }

    @Override
    public TagClipStatusCountRespVO getClipStatusCount(TagClipPageReqVO reqVO) {
        TagClipQuery query = BeanUtils.toBean(reqVO, TagClipQuery.class);
        TagClipStatusCountRespVO respVO = new TagClipStatusCountRespVO();
        respVO.setPendingCount(tagClipRepository.countByMatchStatus(query, TagClipMatchStatusEnum.PENDING.getCode()));
        respVO.setMatchedCount(tagClipRepository.countByMatchStatus(query, TagClipMatchStatusEnum.MATCHED.getCode()));
        respVO.setNoHitCount(tagClipRepository.countByMatchStatus(query, TagClipMatchStatusEnum.NO_HIT.getCode()));
        respVO.setFailedCount(tagClipRepository.countByMatchStatus(query, TagClipMatchStatusEnum.FAILED.getCode()));
        return respVO;
    }

    @Override
    public TagClipDetailRespVO getClipDetail(Long id) {
        TagClipDO clip = tagClipRepository.selectById(id);
        if (clip == null) {
            throw exception(TAG_CLIP_NOT_EXISTS);
        }
        TagClipDetailRespVO detail = BeanUtils.toBean(clip, TagClipDetailRespVO.class);
        detail.setReceiveDelayMs(resolveReceiveDelayMs(clip));
        LocalDateTime[] partitionRange = resolveResultPartitionRange(clip);
        detail.setResults(BeanUtils.toBean(tagResultRpcManager.listByClip(
                clip.getClipId(), partitionRange[0], partitionRange[1]), TagClipResultRespVO.class));
        return detail;
    }

    @Override
    public TagClipRematchRespVO rematch(List<Long> ids, String reason) {
        LinkedHashSet<Long> distinctIds = new LinkedHashSet<>(ids);
        if (distinctIds.size() > MAX_REMATCH_BATCH) {
            log.warn("[rematch] 重匹配超限，size={}, max={}", distinctIds.size(), MAX_REMATCH_BATCH);
            throw exception(TAG_CLIP_REMATCH_BATCH_TOO_LARGE, MAX_REMATCH_BATCH);
        }
        // 重算原因非必填，为空时默认取「当前操作人登录用户名 + 重算」。
        if (reason == null || reason.isBlank()) {
            reason = triggerOperatorResolver.currentOperatorName() + "重算";
        }
        TagClipRematchRespVO response = new TagClipRematchRespVO();
        for (Long id : distinctIds) {
            TagClipDO clip = tagClipRepository.selectById(id);
            if (clip == null) {
                log.warn("[rematch] 台账不存在，跳过，id={}", id);
                response.incrementFailedCount();
                continue;
            }
            try {
                doMatchAndWrite(clip, TagMatchTriggerEnum.MANUAL_REMATCH, reason);
                response.incrementSuccessCount();
            } catch (ServiceException e) {
                if (TagErrorCodeConstants.TAG_CLIP_MATCH_BUSY.getCode().equals(e.getCode())) {
                    response.incrementConflictCount();
                    log.warn("[rematch] CLIP 正在匹配，冲突跳过，id={}, clipId={}", id, clip.getClipId());
                } else {
                    response.incrementFailedCount();
                    log.error("[rematch] 单条重匹配失败，id={}, clipId={}, code={}",
                            id, clip.getClipId(), e.getCode(), e);
                }
            } catch (RuntimeException e) {
                // 批量重匹配单条失败不阻断其余，失败原因已落台账 match_error。
                response.incrementFailedCount();
                log.error("[rematch] 单条重匹配失败，id={}, clipId={}", id, clip.getClipId(), e);
            }
        }
        log.info("[rematch] 手动重匹配完成，requestSize={}, distinctSize={}, successCount={}, "
                        + "conflictCount={}, failedCount={}, reason={}",
                ids.size(), distinctIds.size(), response.getSuccessCount(), response.getConflictCount(),
                response.getFailedCount(), reason);
        return response;
    }

    /**
     * 匹配并写结果的核心流程：引擎计算 → 先删后写 → 回填台账状态。
     * 先删后写以 entity_type=CLIP + entity_id=clip_id + source=DC_MANUAL 限定，幂等且不误伤其他来源。
     */
    private void doMatchAndWrite(TagClipDO clip, TagMatchTriggerEnum trigger) {
        doMatchAndWrite(clip, trigger, null, null);
    }

    private void doMatchAndWrite(TagClipDO clip, TagMatchTriggerEnum trigger, String rematchReason) {
        doMatchAndWrite(clip, trigger, null, rematchReason);
    }

    private Integer doMatchAndWrite(TagClipDO clip, TagMatchTriggerEnum trigger, Map<Long, String> planVersionCache) {
        return doMatchAndWrite(clip, trigger, planVersionCache, null);
    }

    private Integer doMatchAndWrite(TagClipDO clip, TagMatchTriggerEnum trigger,
                                    Map<Long, String> planVersionCache, String rematchReason) {
        return tagClipMatchLockManager.execute(clip.getClipId(),
                () -> matchAndWriteLocked(clip, trigger, planVersionCache, rematchReason));
    }

    private Integer matchAndWriteLocked(TagClipDO clip, TagMatchTriggerEnum trigger,
                                        Map<Long, String> planVersionCache, String rematchReason) {
        String clipId = clip.getClipId();
        try {
            ClipMatchResultDTO matchResult;
            if (rematchReason != null && !rematchReason.isBlank()) {
                Map<Long, String> cache = planVersionCache == null ? new HashMap<>() : planVersionCache;
                matchResult = clipMatchEngine.match(clip, trigger, cache, rematchReason);
            } else {
                matchResult = planVersionCache == null ? clipMatchEngine.match(clip, trigger)
                        : clipMatchEngine.match(clip, trigger, planVersionCache);
            }
            // 先删旧结果再写新结果，保证重复消息 / 重匹配不会累积脏数据。
            int deleted = tagResultRpcManager.deleteByClip(clipId);
            tagResultRpcManager.writeResults(matchResult.getResults());
            // 回填台账。
            TagClipDO update = new TagClipDO();
            update.setId(clip.getId());
            update.setMatchStatus(matchResult.getMatchStatus());
            update.setMatchTime(System.currentTimeMillis());
            update.setMatchTagCount(matchResult.getMatchTagCount());
            update.setMatchError(nullToEmpty(matchResult.getMatchError()));
            update.setUpdater(SYSTEM_OPERATOR);
            tagClipRepository.update(update);
            log.info("[doMatchAndWrite] CLIP 匹配写结果完成，clipId={}, trigger={}, matchStatus={}, deletedOld={}, writtenRows={}", clipId, trigger.getCode(), matchResult.getMatchStatus(), deleted, matchResult.getResults().size());
            return matchResult.getMatchStatus();
        } catch (RuntimeException e) {
            // 瞬时错误（多为 RPC 失败）：落 FAILED 便于台账可见，再抛出触发 MQ 重试。
            markFailed(clip, e.getMessage());
            log.error("[doMatchAndWrite] CLIP 匹配写结果失败，已标记 FAILED 并抛出重试，clipId={}, trigger={}", clipId, trigger.getCode(), e);
            throw e;
        }
    }

    @Override
    public TagClipBatchMatchRespDTO submitBatchMatch(TagClipBatchMatchReqDTO reqDTO) {
        if (reqDTO == null || !reqDTO.isConditionPresent()) {
            throw exception(TagErrorCodeConstants.TAG_CLIP_BATCH_CONDITION_REQUIRED);
        }
        TagClipBatchMatchQuery query = BeanUtils.toBean(reqDTO, TagClipBatchMatchQuery.class);
        return tagClipBatchTaskManager.submit(task -> runBatchMatch(query, task));
    }

    @Override
    public TagClipBatchMatchRespDTO getBatchMatchTask(String taskId) {
        return tagClipBatchTaskManager.get(taskId);
    }

    private void runBatchMatch(TagClipBatchMatchQuery query, TagClipBatchMatchRespDTO task) {
        Long upperId = tagClipRepository.selectMaxId();
        task.setUpperId(upperId);
        tagClipBatchTaskManager.save(task);
        if (upperId == null) {
            return;
        }
        while (task.getLastId() < upperId) {
            if (Thread.currentThread().isInterrupted()) {
                throw exception(TagErrorCodeConstants.TAG_CLIP_MATCH_INTERRUPTED);
            }
            List<TagClipDO> clips = tagClipRepository.selectMatchBatch(query, task.getLastId(), upperId, BATCH_SIZE);
            if (clips.isEmpty()) {
                break;
            }
            Map<Long, String> planVersionCache = new ConcurrentHashMap<>();
            List<CompletableFuture<Integer>> futures = new ArrayList<>(clips.size());
            try {
                for (TagClipDO clip : clips) {
                    futures.add(tagClipBatchTaskManager.matchAsync(() -> matchBatchClip(clip, planVersionCache)));
                }
            } finally {
                // 即使提交被拒绝，也要等已提交部分全部结束，不能提前释放任务锁或启动下一批。
                tagClipBatchTaskManager.awaitBatch(futures);
            }
            for (CompletableFuture<Integer> future : futures) {
                Integer status = future.join();
                task.setProcessedCount(task.getProcessedCount() + 1);
                if (TagClipMatchStatusEnum.MATCHED.getCode().equals(status)) {
                    task.setMatchedCount(task.getMatchedCount() + 1);
                } else if (TagClipMatchStatusEnum.NO_HIT.getCode().equals(status)) {
                    task.setNoHitCount(task.getNoHitCount() + 1);
                } else {
                    task.setFailedCount(task.getFailedCount() + 1);
                }
            }
            task.setLastId(clips.get(clips.size() - 1).getId());
            tagClipBatchTaskManager.save(task);
            log.info("[runBatchMatch] 批次完成，taskId={}, lastId={}, processed={}, matched={}, noHit={}, failed={}", task.getTaskId(), task.getLastId(), task.getProcessedCount(), task.getMatchedCount(), task.getNoHitCount(), task.getFailedCount());
        }
    }

    private Integer matchBatchClip(TagClipDO clip, Map<Long, String> planVersionCache) {
        try {
            return doMatchAndWrite(clip, TagMatchTriggerEnum.MANUAL_REMATCH, planVersionCache);
        } catch (RuntimeException e) {
            // 获取锁失败时不能回填台账，以免覆盖另一个正在运行的匹配；仍计入本任务失败数。
            log.error("[matchBatchClip] 单条失败，不阻断其余 CLIP，id={}, clipId={}", clip.getId(), clip.getClipId(), e);
            return TagClipMatchStatusEnum.FAILED.getCode();
        }
    }

    /** 把台账标记为匹配失败并记录原因，截断到列宽以内。 */
    private void markFailed(TagClipDO clip, String error) {
        try {
            TagClipDO update = new TagClipDO();
            update.setId(clip.getId());
            update.setMatchStatus(TagClipMatchStatusEnum.FAILED.getCode());
            update.setMatchTime(System.currentTimeMillis());
            update.setMatchTagCount(0);
            update.setMatchError(truncate(error, 512));
            update.setUpdater(SYSTEM_OPERATOR);
            tagClipRepository.update(update);
        } catch (RuntimeException ex) {
            // 标记失败本身再出错时只能记日志，不能掩盖原始异常。
            log.error("[markFailed] 回填失败状态出错，clipId={}", clip.getClipId(), ex);
        }
    }

    private static boolean isPresent(String text) {
        return text != null && !text.isBlank();
    }

    private static String nullToEmpty(String text) {
        return text == null ? "" : text;
    }

    private static String truncate(String text, int max) {
        if (text == null) {
            return "";
        }
        return text.length() <= max ? text : text.substring(0, max);
    }

    private static Long resolveReceiveDelayMs(TagClipDO clip) {
        if (clip.getReceiveTime() == null || clip.getCreateTime() == null) {
            return null;
        }
        long createTime = clip.getCreateTime().atZone(BUSINESS_ZONE_ID).toInstant().toEpochMilli();
        return Math.max(0L, clip.getReceiveTime() - createTime);
    }

    /** 只查最近一次匹配结果所在季度，确保 mining 的 infra_tag_result 查询只命中一个分区。 */
    private static LocalDateTime[] resolveResultPartitionRange(TagClipDO clip) {
        LocalDateTime anchor;
        if (clip.getMatchTime() != null) {
            anchor = LocalDateTime.ofInstant(Instant.ofEpochMilli(clip.getMatchTime()), BUSINESS_ZONE_ID);
        } else if (clip.getReceiveTime() != null) {
            anchor = LocalDateTime.ofInstant(Instant.ofEpochMilli(clip.getReceiveTime()), BUSINESS_ZONE_ID);
        } else {
            anchor = clip.getCreateTime();
        }
        int firstMonthOfQuarter = ((anchor.getMonthValue() - 1) / 3) * 3 + 1;
        LocalDateTime quarterStart = LocalDateTime.of(anchor.getYear(), firstMonthOfQuarter, 1, 0, 0);
        LocalDateTime quarterEnd = quarterStart.plusMonths(3);
        return new LocalDateTime[]{quarterStart, quarterEnd};
    }
}
