package com.deepway.adc.datamini.job;

import com.deepway.adc.datamini.service.tagger.TaggerPendingEventService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** 定期重处理已可靠保存、但尚未能关联或落库的本地事件。 */
@Slf4j
@Component
@RequiredArgsConstructor
@ConditionalOnProperty(name = "dataclip.tagger-management.pending-event.enabled",
        havingValue = "true", matchIfMissing = true)
public class TaggerPendingEventScheduler {

    private final TaggerPendingEventService pendingEventService;

    @Scheduled(fixedDelayString = "${dataclip.tagger-management.pending-event.fixed-delay:30000}")
    public void replay() {
        try {
            pendingEventService.replayReadyEvents();
        } catch (Exception e) {
            log.error("[TaggerPendingEventScheduler] 待处理事件扫描失败", e);
        }
    }
}
