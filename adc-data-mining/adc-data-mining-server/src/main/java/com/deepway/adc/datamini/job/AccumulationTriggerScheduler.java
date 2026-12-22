package com.deepway.adc.datamini.job;

import com.deepway.adc.datamini.config.TaggerProperties;
import com.deepway.adc.datamini.repository.TaggerClipTagGapRepository;
import com.deepway.adc.datamini.service.tagger.TaggerDispatchService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.util.List;

/**
 * 攒批超时 T 兜底触发调度器（设计文档 §5.3：N 未攒满但最早归入已等待超过 T → 关窗发起）
 * <p>
 * 与事件驱动的攒满 N 触发共用 {@link TaggerDispatchService#dispatchInstance}，
 * 攒批窗口锁互斥 + CAS 关窗保证与并发事件触发不重复发起。
 */
@Slf4j
@Component
@RequiredArgsConstructor
@ConditionalOnProperty(name = "dataclip.tagger-management.accumulation-scheduler.enabled",
        havingValue = "true", matchIfMissing = true)
public class AccumulationTriggerScheduler {

    /** 单轮最多触发的实例数（防止单轮过载） */
    private static final int SCAN_LIMIT = 10;

    private final TaggerClipTagGapRepository clipTagGapRepository;
    private final TaggerDispatchService taggerDispatchService;
    private final TaggerProperties taggerProperties;

    /**
     * 周期扫描：READY 实例名下最早归入时间已超过窗口 T（全局参数实时读取，不落行）
     */
    @Scheduled(fixedDelayString = "${dataclip.tagger-management.accumulation-scheduler.fixed-delay:5000}")
    public void scanTimeoutReadyTasks() {
        int windowSec = taggerProperties.getMicroBatchWindowSec();
        List<Long> taskIds = clipTagGapRepository.selectTimeoutReadyTaskIds(windowSec, SCAN_LIMIT);
        for (Long taskId : taskIds) {
            try {
                log.info("[AccumulationTriggerScheduler] 攒批等待超 T={}s，兜底触发, taskId={}", windowSec, taskId);
                taggerDispatchService.dispatchInstance(taskId);
            } catch (Exception e) {
                // 单实例失败不影响其余实例；缺口保留，下轮重试
                log.error("[AccumulationTriggerScheduler] 兜底触发失败, taskId={}", taskId, e);
            }
        }
    }
}
