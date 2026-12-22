package com.deepway.adc.datamini.job;

import com.deepway.adc.datamini.service.tagger.TaggerErrorNoticeService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Tagger 失败监控告警调度器（doc/tagger-error-notice-design.md，默认 10 分钟）。
 * <p>
 * 扫 tagger_callback_record 窗口 FAILED 行，分级（平台级 / 持续 / 汇总）后钉钉外发，
 * 顺带保留期清理。多实例分布式限流由 {@code ScheduledTaskLockAspect} 保障——
 * 同一时刻仅一个实例执行。
 */
@Slf4j
@Component
@RequiredArgsConstructor
@ConditionalOnProperty(name = "dataclip.tagger-management.error-notice.enabled",
        havingValue = "true", matchIfMissing = true)
public class TaggerErrorNoticeScheduler {

    private final TaggerErrorNoticeService errorNoticeService;

    @Scheduled(fixedDelayString = "${dataclip.tagger-management.error-notice.fixed-delay:300000}")
    public void notice() {
        try {
            errorNoticeService.scanOnce();
        } catch (Exception e) {
            log.error("[TaggerErrorNoticeScheduler] 失败监控告警执行失败", e);
        }
    }
}
