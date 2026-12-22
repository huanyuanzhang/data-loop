package com.deepway.adc.datamini.job;

import com.deepway.adc.datamini.dal.dataobject.TaggerPipelineRunRefDO;
import com.deepway.adc.datamini.config.TaggerProperties;
import com.deepway.adc.datamini.repository.TaggerPipelineRunRefRepository;
import com.deepway.adc.datamini.service.tagger.PipelineCallbackService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.util.List;

/**
 * run 超时巡检调度器（设计文档 §5.3 回调丢失兜底，模块 E）
 * <p>
 * 扫描未结算（PENDING）停留超过任务级 dispatch_timeout_sec（阈值落定在任务行，差异化阈值）的 run。
 * 平台无 run 反查契约：是否结束只看本地回调事实，交由
 * {@link PipelineCallbackService#settleRunByPatrol} 判定——
 * 全部 clip 已回调收齐（都执行完）→ 正常收齐结算；仍有 clip 未回调（回调丢失）→ 超时兜底结算
 * （CAS 保证与迟到回调先到先生效，不重复处理）。
 */
@Slf4j
@Component
@RequiredArgsConstructor
@ConditionalOnProperty(name = "dataclip.tagger-management.patrol-scheduler.enabled",
        havingValue = "true", matchIfMissing = true)
public class RunTimeoutPatrolScheduler {

    private final TaggerPipelineRunRefRepository pipelineRunRefRepository;
    private final PipelineCallbackService pipelineCallbackService;
    private final TaggerProperties taggerProperties;

    @Scheduled(fixedDelayString = "${dataclip.tagger-management.patrol-scheduler.fixed-delay:60000}")
    public void patrol() {
        int batchSize = taggerProperties.getPatrolScheduler().getBatchSize();
        List<TaggerPipelineRunRefDO> timeoutRuns = pipelineRunRefRepository.selectTimeoutRuns(batchSize);
        if (timeoutRuns.isEmpty()) {
            return;
        }
        log.info("[RunTimeoutPatrolScheduler] 扫描到超时候选 run {} 个", timeoutRuns.size());
        for (TaggerPipelineRunRefDO runRef : timeoutRuns) {
            try {
                pipelineCallbackService.settleRunByPatrol(runRef);
            } catch (Exception e) {
                // 单 run 失败不影响其余；下轮巡检重试
                log.error("[RunTimeoutPatrolScheduler] 巡检结算失败, runId={}", runRef.getPipelineRunId(), e);
            }
        }
    }
}
