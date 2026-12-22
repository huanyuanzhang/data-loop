package com.deepway.adc.data.management.job;

import com.deepway.adc.data.management.service.dataset.DatasetImportService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 数据集挖掘任务导入兜底定时任务。
 * <p>
 * 异步导入依赖线程池提交，若提交时线程池满、或节点宕机导致 RUNNING 任务心跳中断，
 * 任务可能长期停留在 PENDING/RUNNING。本任务每分钟扫描一次：
 * PENDING 重新提交执行；RUNNING 心跳超时的重置为 PENDING（下一轮再拉起）。
 * 由 ScheduledTaskLockAspect 保证分布式单节点执行。
 */
@Slf4j
@Component
@EnableScheduling
@RequiredArgsConstructor
public class DatasetImportRecoveryJob {

    private final DatasetImportService datasetImportService;

    @Scheduled(fixedDelay = 60_000L, initialDelay = 60_000L)
    public void recoverImportJobs() {
        try {
            int submitted = datasetImportService.scanAndRecover();
            if (submitted > 0) {
                log.info("[recoverImportJobs][本轮重新提交 {} 个 PENDING 导入任务]", submitted);
            }
        } catch (Exception e) {
            log.error("[recoverImportJobs][扫描恢复导入任务异常]", e);
        }
    }
}
