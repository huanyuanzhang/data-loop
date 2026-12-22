package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.config.TaggerProperties;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerErrorCodes;
import com.deepway.adc.datamini.dal.dataobject.TaggerPendingEventDO;
import com.deepway.adc.datamini.repository.TaggerPendingEventRepository;
import com.deepway.adc.datamini.framework.util.JsonUtils;
import com.deepway.adc.datamini.mq.message.ClipCreatedMessage;
import com.deepway.adc.datamini.mq.message.PipelineCallbackMessage;
import com.deepway.adc.framework.common.exception.ServiceException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.LocalDateTime;
import java.util.List;

/**
 * 将 MQ 已收到但暂不能处理的事件可靠落库，并以租约方式重处理。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class TaggerPendingEventService {

    public static final String CLIP_CREATED = "CLIP_CREATED";
    public static final String PIPELINE_CALLBACK = "PIPELINE_CALLBACK";

    private final TaggerPendingEventRepository pendingEventRepository;
    private final PipelineCallbackService pipelineCallbackService;
    private final RealtimeGapService realtimeGapService;
    private final TaggerProperties taggerProperties;

    public void saveCallback(String topic, String tag, String consumerGroup, String messageId, String payload,
                             PipelineCallbackMessage message) {
        save(PIPELINE_CALLBACK, topic, tag, consumerGroup, messageId, payload,
                message.getPipelineId(), message.getPipelineRunId(), message.getClipNo());
    }

    public void saveClipCreated(String topic, String tag, String consumerGroup, String messageId, String payload,
                                ClipCreatedMessage message) {
        save(CLIP_CREATED, topic, tag, consumerGroup, messageId, payload, null, null, message.getClipNo());
    }

    /** 查询被隔离、需人工研判的待处理事件（管理端展示，见 P0-04 / P0-06 授权重放入口）。 */
    public List<TaggerPendingEventDO> listQuarantined(int limit) {
        return pendingEventRepository.selectQuarantined(limit);
    }

    /**
     * 授权重放隔离事件：重置为 WAITING 交由重处理调度器再次驱动（链路幂等）。
     * 窗口刷新按事件类型区分——PIPELINE_CALLBACK 不刷新（人工授权即视为确认手动发起，
     * 下次调度直接满足过期判定转手动入账；若刷新，默认 24h 等待窗口内永远走不到手动入账）；
     * 其余类型（CLIP_CREATED）刷新，避免 clip 未落库时立即再隔离。
     */
    public boolean replayQuarantined(Long id) {
        TaggerPendingEventDO event = pendingEventRepository.selectById(id);
        if (event == null) {
            return false;
        }
        boolean refreshWindow = !PIPELINE_CALLBACK.equals(event.getEventType());
        boolean replayed = pendingEventRepository.replay(id, refreshWindow) > 0;
        if (replayed) {
            log.warn("[TaggerPendingEventService] 隔离事件已授权重放, eventId={}, type={}, refreshWindow={}",
                    id, event.getEventType(), refreshWindow);
        }
        return replayed;
    }

    public void replayReadyEvents() {
        TaggerProperties.PendingEvent config = taggerProperties.getPendingEvent();
        List<TaggerPendingEventDO> events = pendingEventRepository.selectReady(config.getBatchSize());
        for (TaggerPendingEventDO event : events) {
            if (pendingEventRepository.claim(event.getId(), config.getLeaseSeconds()) == 0) {
                continue;
            }
            try {
                replay(event, config);
            } catch (Exception e) {
                log.error("[TaggerPendingEventService] 重处理失败, eventId={}, type={}", event.getId(),
                        event.getEventType(), e);
                pendingEventRepository.release(event.getId(), abbreviate(e.getMessage()), config.getRetryDelaySeconds());
            }
        }
    }

    private void replay(TaggerPendingEventDO event, TaggerProperties.PendingEvent config) throws Exception {
        if (PIPELINE_CALLBACK.equals(event.getEventType())) {
            PipelineCallbackMessage message = JsonUtils.getMapper().readValue(event.getPayload(), PipelineCallbackMessage.class);
            if (pipelineCallbackService.handleCallback(message)) {
                pendingEventRepository.markDone(event.getId());
                return;
            }
            // 未超等待窗口：release 重试（覆盖回调先于 run_ref 落库的乱序）
            if (!isExpired(event, config)) {
                pendingEventRepository.release(event.getId(), "尚未登记对应 run_ref", config.getRetryDelaySeconds());
                return;
            }
            // 已超等待窗口：按手动结果入账（成功终结 markDone；存在未登记 tagger_code 则留人工 quarantine，
            // 人工登记 tagger 后授权重放，幂等键防双计）
            if (pipelineCallbackService.settleManualResult(message)) {
                pendingEventRepository.markDone(event.getId());
            } else {
                pendingEventRepository.quarantine(event.getId(),
                        "run_ref 未登记且 tagger_code 未登记，超过等待窗口留人工");
            }
            return;
        }
        if (CLIP_CREATED.equals(event.getEventType())) {
            ClipCreatedMessage message = JsonUtils.getMapper().readValue(event.getPayload(), ClipCreatedMessage.class);
            try {
                realtimeGapService.onClipCreated(message.getClipNo());
                pendingEventRepository.markDone(event.getId());
            } catch (ServiceException e) {
                if (e.getCode() == TaggerErrorCodes.CLIP_NOT_FOUND) {
                    waitOrQuarantine(event, config, "clip 尚未落库");
                    return;
                }
                throw e;
            }
            return;
        }
        pendingEventRepository.quarantine(event.getId(), "未知待处理事件类型: " + event.getEventType());
    }

    /** 等待窗口过期判定（提取复用：重放路由按"未过期 release / 已过期手动入账"分流） */
    private static boolean isExpired(TaggerPendingEventDO event, TaggerProperties.PendingEvent config) {
        LocalDateTime firstReceivedAt = event.getFirstReceivedAt();
        return firstReceivedAt != null
                && Duration.between(firstReceivedAt, LocalDateTime.now()).getSeconds() >= config.getWaitWindowSeconds();
    }

    private void waitOrQuarantine(TaggerPendingEventDO event, TaggerProperties.PendingEvent config, String reason) {
        if (isExpired(event, config)) {
            pendingEventRepository.quarantine(event.getId(), reason + "，超过等待窗口");
            return;
        }
        pendingEventRepository.release(event.getId(), reason, config.getRetryDelaySeconds());
    }

    private void save(String eventType, String topic, String tag, String consumerGroup, String messageId,
                      String payload, String pipelineId, String pipelineRunId, String clipNo) {
        TaggerPendingEventDO event = new TaggerPendingEventDO();
        event.setEventType(eventType);
        event.setTopic(topic);
        event.setTag(tag);
        event.setConsumerGroup(consumerGroup);
        event.setMessageId(messageId);
        event.setPayload(payload);
        event.setPipelineId(pipelineId);
        event.setPipelineRunId(pipelineRunId);
        event.setClipNo(clipNo);
        pendingEventRepository.insertIgnore(event);
    }

    private static String abbreviate(String value) {
        if (value == null) {
            return "未知错误";
        }
        return value.length() <= 512 ? value : value.substring(0, 512);
    }
}
