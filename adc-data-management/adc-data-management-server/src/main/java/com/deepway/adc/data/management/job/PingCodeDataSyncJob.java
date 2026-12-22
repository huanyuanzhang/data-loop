package com.deepway.adc.data.management.job;

import com.deepway.adc.data.management.framework.pingcode.config.PingCodeProperties;
import com.deepway.adc.data.management.job.aop.RunOnEveryNode;
import com.deepway.adc.data.management.job.params.ComTimeParam;
import com.deepway.adc.data.management.service.datajob.PingCodeDataSyncService;
import com.deepway.adc.data.management.service.datajob.RtTaskEventService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * PingCode 数据同步定时任务
 * <p>
 * 使用 Spring @Scheduled + Redisson 分布式锁实现：
 * - 默认走切面锁控制
 * - 标记 @RunOnEveryNode 的任务跳过分布式锁，每个节点都执行
 * - 获取锁失败时自动降级跳过，不影响其他节点
 */
@Slf4j
@Component
@EnableScheduling
@RequiredArgsConstructor
public class PingCodeDataSyncJob {

    private final PingCodeDataSyncService pingCodeDataSyncService;
    private final RtTaskEventService rtTaskEventService;
    private final PingCodeProperties pingCodeProperties;

    /**
     * 定时同步 PingCode chuangjianlaiyuan 属性中 tui/trigger/mpci 选项的 _id 缓存到 Redis（mpci 存在才缓存）
     * 每小时执行一次
     */
    @Scheduled(initialDelay = 5000, fixedRate = 3600000)
    public void syncChuangjianlaiyuanCache() {
        if (!pingCodeProperties.isSyncEnabled()) return;
        pingCodeDataSyncService.syncChuangjianlaiyuanCache();
    }

    /**
     * 同步 PingCode 项目属性选项缓存到 Redis（车辆 + bug级别）
     * 启动时立即执行，之后每小时执行一次
     */
    @Scheduled(initialDelay = 5000, fixedRate = 3600000)
    public void syncProjectPropertyCache() {
        if (!pingCodeProperties.isSyncEnabled()) return;
        pingCodeDataSyncService.syncProjectPropertyCache();
    }

    /**
     * 定时查询一段时间内 chuangjianlaiyuan 为 tui/trigger 的工作项
     */
    @Scheduled(cron = "0 * * * * ?")
    public void syncTuiWorkItems() {
        if (!pingCodeProperties.isSyncEnabled()) return;
        // 默认查询最近6天的数据
        ComTimeParam param = buildDefaultTimeParam();
        log.info("syncTuiWorkItems param: {}", param);
        pingCodeDataSyncService.syncTuiWorkItems(param);
    }

    /**
     * 定时更新 PingCode 问题，绑定数据地址
     */
    @Scheduled(cron = "0 * * * * ?")
    public void pingcodeBugIdUpdateJob() {
        if (!pingCodeProperties.isSyncEnabled()) return;
        rtTaskEventService.pingcodeBugIdUpdateJob();
    }

    /**
     * 构建默认时间参数：Nacos 未配置时查询最近6天
     */
    private ComTimeParam buildDefaultTimeParam() {
        ComTimeParam configuredParam = pingCodeProperties.getTuiWorkItemsTimeParam();
        ComTimeParam param = new ComTimeParam();
        param.setOffDay(configuredParam == null || configuredParam.getOffDay() == null ? 6 : configuredParam.getOffDay());
        param.setOffHour(configuredParam == null || configuredParam.getOffHour() == null ? 0 : configuredParam.getOffHour());
        param.setOffMin(configuredParam == null || configuredParam.getOffMin() == null ? 0 : configuredParam.getOffMin());
        return param;
    }
}
