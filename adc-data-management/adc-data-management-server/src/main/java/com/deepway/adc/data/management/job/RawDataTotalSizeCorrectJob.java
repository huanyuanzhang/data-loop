package com.deepway.adc.data.management.job;

import cn.hutool.core.map.MapUtil;
import cn.hutool.core.util.StrUtil;
import com.deepway.adc.data.management.service.rawdata.RawDataService;
import com.deepway.adc.data.management.util.BosUtil;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.util.Map;

/**
 * 原始数据 totalSize 校正定时任务。
 * <p>
 * RawDataIngestService 入库时将 storagePath -> fileCount 写入 Redis Hash，
 * 本任务周期性扫描该清单，对比 BOS 目录下实际文件数（排除 metadata.yaml/yml），
 * 文件数一致时说明文件已全部上传，计算准确总大小并回写 raw_data 表，随后删除 Redis 条目。
 * <p>
 * 分布式锁与租户上下文由 {@link com.deepway.adc.data.management.job.aop.ScheduledTaskLockAspect} 自动处理。
 */
@Slf4j
@Component
@EnableScheduling
@RequiredArgsConstructor
public class RawDataTotalSizeCorrectJob {

    private static final String REDIS_KEY_PENDING_SIZE = "dm:rawdata:pending-size";

    private final StringRedisTemplate stringRedisTemplate;
    private final BosUtil bosUtil;
    private final RawDataService rawDataService;

    /**
     * 每1小时执行一次，由 ScheduledTaskLockAspect 保证分布式单实例执行。
     */
    @Scheduled(cron = "0 0 * * * ?")
    public void correctTotalSize() {
        Map<Object, Object> pendingMap = stringRedisTemplate.opsForHash().entries(REDIS_KEY_PENDING_SIZE);
        if (MapUtil.isEmpty(pendingMap)) {
            return;
        }
        log.info("[RawDataTotalSizeCorrectJob][correctTotalSize][待校正路径数量={}]", pendingMap.size());

        int success = 0;
        int skip = 0;
        int fail = 0;
        for (Map.Entry<Object, Object> entry : pendingMap.entrySet()) {
            String storagePath = (String) entry.getKey();
            String expectedCountStr = (String) entry.getValue();
            try {
                if (StrUtil.isBlank(storagePath) || StrUtil.isBlank(expectedCountStr)) {
                    stringRedisTemplate.opsForHash().delete(REDIS_KEY_PENDING_SIZE, storagePath);
                    continue;
                }
                int expectedCount = Integer.parseInt(expectedCountStr);
                int actualCount = bosUtil.countDirectoryFiles(storagePath);
                if (actualCount != expectedCount) {
                    skip++;
                    continue;
                }
                // 文件数对齐，计算准确总大小并更新
                Long totalSize = bosUtil.calculateDirectoryTotalSize(storagePath);
                int updated = rawDataService.updateTotalSizeByStoragePath(storagePath, totalSize);
                if (updated > 0) {
                    stringRedisTemplate.opsForHash().delete(REDIS_KEY_PENDING_SIZE, storagePath);
                    log.info("[RawDataTotalSizeCorrectJob][correctTotalSize][校正成功 storagePath={}, totalSize={}]", storagePath, totalSize);
                    success++;
                } else {
                    fail++;
                }
            } catch (Exception e) {
                log.error("[RawDataTotalSizeCorrectJob][correctTotalSize][处理失败 storagePath={}]", storagePath, e);
                fail++;
            }
        }
        log.info("[RawDataTotalSizeCorrectJob][correctTotalSize][本轮完成 success={}, skip={}, fail={}]", success, skip, fail);
    }
}
