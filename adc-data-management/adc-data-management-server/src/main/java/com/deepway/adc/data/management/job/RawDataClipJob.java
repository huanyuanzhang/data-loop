package com.deepway.adc.data.management.job;

import com.deepway.adc.data.management.service.rawdata.RawDataPairingService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 原始数据相关定时任务
 * <p>
 * bag 主从配对：（仅针对 DB3 数据）。
 * <ul>
 *   <li>主流程（每小时，上次执行完成后等待1小时）：从 Redis 待配对分组中随机抽取分组进行配对，完全覆盖的 master 从 Redis 移除</li>
 *   <li>兜底流程（每日凌晨0点）：扫描 DB 中未完成配对的 master，回填到 Redis 待配对队列</li>
 * </ul>
 * ebag clip 触发（上次执行完成后等待10分钟）：扫描更新时间超过半小时的 ebag master，直接触发 clip 切分流水线。
 * <p>
 * 分布式单实例执行与租户上下文由 ScheduledTaskLockAspect 自动处理。
 */
@Slf4j
@Component
@EnableScheduling
@RequiredArgsConstructor
public class RawDataClipJob {

    /**
     * 单轮最多处理的分组/master 数。
     */
    private static final int MAX_BATCH = 1000;

    private final RawDataPairingService rawDataPairingService;

    /**
     * 上次执行完成后等待1小时再执行下一次：从 Redis 待配对队列处理。
     */
    @Scheduled(fixedDelay = 3600_000L, initialDelay = 60_000L)
    public void pairFromRedis() {
        long start = System.currentTimeMillis();
        log.info("[RawDataClipJob#pairFromRedis][开始执行]");
        try {
            int paired = rawDataPairingService.pairMastersFromRedis(MAX_BATCH);
            log.info("[RawDataClipJob#pairFromRedis][执行完成 paired={}, cost={}ms]",
                    paired, System.currentTimeMillis() - start);
        } catch (Exception e) {
            log.error("[RawDataClipJob#pairFromRedis][执行异常, cost={}ms]",
                    System.currentTimeMillis() - start, e);
        }
    }

    /**
     * 每日凌晨 0 点执行：DB 兜底扫描，将未完成配对的 master 回填到 Redis。
     */
    @Scheduled(cron = "0 0 0 * * ?")
    public void pairFromDbFallback() {
        long start = System.currentTimeMillis();
        log.info("[RawDataClipJob#pairFromDbFallback][开始执行]");
        try {
            int added = rawDataPairingService.pairUnpairedMasters();
            log.info("[RawDataClipJob#pairFromDbFallback][执行完成 addedToRedis={}, cost={}ms]",
                    added, System.currentTimeMillis() - start);
        } catch (Exception e) {
            log.error("[RawDataClipJob#pairFromDbFallback][执行异常, cost={}ms]",
                    System.currentTimeMillis() - start, e);
        }
    }

    /**
     * 上次执行完成后等待10分钟再执行下一次：扫描更新时间超过半小时的 ebag master，直接触发 clip 切分流水线。
     */
    @Scheduled(fixedDelay = 600_000L, initialDelay = 60_000L)
    public void triggerEbagClip() {
        long start = System.currentTimeMillis();
        log.info("[RawDataClipJob#triggerEbagClip][开始执行]");
        try {
            int triggered = rawDataPairingService.triggerEbagClip();
            log.info("[RawDataClipJob#triggerEbagClip][执行完成 triggered={}, cost={}ms]",
                    triggered, System.currentTimeMillis() - start);
        } catch (Exception e) {
            log.error("[RawDataClipJob#triggerEbagClip][执行异常, cost={}ms]",
                    System.currentTimeMillis() - start, e);
        }
    }
}
