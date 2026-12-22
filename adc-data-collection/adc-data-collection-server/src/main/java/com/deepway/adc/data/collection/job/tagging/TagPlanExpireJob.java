package com.deepway.adc.data.collection.job.tagging;

import com.deepway.adc.data.collection.service.tagging.TagPlanService;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 打标计划到期自动关闭定时任务。
 *
 * <p>每天扫描 dateTo 早于当天的进行中计划，批量置为已关闭，避免过期计划在列表里仍显示「进行中」。
 * 分布式锁由 {@code ScheduledTaskLockAspect} 统一兜底，同一时刻仅一个节点执行。</p>
 */
@Component
@Slf4j
public class TagPlanExpireJob {

    @Resource
    private TagPlanService tagPlanService;

    /**
     * 每天 00:05 扫描并关闭到期打标计划。
     */
    @Scheduled(cron = "0 5 0 * * ?")
    public void closeExpiredPlansScheduled() {
        try {
            tagPlanService.closeExpiredPlans();
        } catch (Exception e) {
            log.warn("closeExpiredPlansScheduled,到期计划关闭失败,Exception={}", e.getMessage(), e);
        }
    }
}
