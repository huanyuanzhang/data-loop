package com.deepway.adc.data.collection.job.trigger;

import com.deepway.adc.data.collection.service.trigger.DriverAudioMatchService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 驾驶员语音匹配定时任务。
 * <p>
 * 周期性取最近 N 条未匹配事件，按 VIN 分组查询语音平台后在内存中完成匹配。
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class TriggerDriverAudioJob {

    /**
     * 执行间隔：2 分钟。
     */
    private static final long MATCH_INTERVAL_MILLIS = 2 * 60 * 1000L;

    private final DriverAudioMatchService driverAudioMatchService;

    /**
     * 批量扫描未匹配语音的事件并执行匹配。
     * <p>
     * 首次延迟 30 秒执行，此后每 2 分钟执行一次。
     */
    @Scheduled(fixedDelay = MATCH_INTERVAL_MILLIS, initialDelay = 2)
    public void matchDriverAudioScheduled() {
        try {
            driverAudioMatchService.batchMatchUnmatchedEvents();
        } catch (Exception e) {
            log.warn("matchDriverAudioScheduled,驾驶员语音匹配定时任务异常,Exception={}", e.getMessage(), e);
        }
    }

}
