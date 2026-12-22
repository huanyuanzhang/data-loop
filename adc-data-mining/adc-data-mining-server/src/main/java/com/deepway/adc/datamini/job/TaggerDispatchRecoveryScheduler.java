package com.deepway.adc.datamini.job;

import com.deepway.adc.datamini.config.TaggerProperties;
import com.deepway.adc.datamini.dal.dataobject.TaggerDispatchBatchDO;
import com.deepway.adc.datamini.repository.TaggerDispatchBatchRepository;
import com.deepway.adc.datamini.service.tagger.TaggerDispatchRecoveryService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** 扫描发送中断后没有 run_ref 的批次，避免任务永久停在 RUNNING。 */
@Slf4j
@Component
@RequiredArgsConstructor
@ConditionalOnProperty(name = "dataclip.tagger-management.dispatch-recovery.enabled",
        havingValue = "true", matchIfMissing = true)
public class TaggerDispatchRecoveryScheduler {

    private final TaggerProperties taggerProperties;
    private final TaggerDispatchBatchRepository dispatchBatchRepository;
    private final TaggerDispatchRecoveryService recoveryService;

    @Scheduled(fixedDelayString = "${dataclip.tagger-management.dispatch-recovery.fixed-delay:60000}")
    public void patrol() {
        TaggerProperties.DispatchRecovery config = taggerProperties.getDispatchRecovery();
        for (TaggerDispatchBatchDO batch : dispatchBatchRepository
                .selectStaleUnregistered(config.getTimeoutSec(), config.getBatchSize())) {
            try {
                recoveryService.recover(batch);
            } catch (Exception e) {
                log.error("[TaggerDispatchRecoveryScheduler] 发起异常收尾失败, batchId={}", batch.getId(), e);
            }
        }
    }
}
