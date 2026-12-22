package com.deepway.adc.data.management.service.viz;

import com.deepway.adc.data.management.dal.dataobject.viz.VizDataDO;
import com.deepway.adc.data.management.dal.mysql.viz.VizDataMapper;
import com.deepway.adc.data.management.dal.redis.RedisKeyConstants;
import com.deepway.adc.data.management.enums.viz.VizConvertStatusEnum;
import com.deepway.adc.data.management.framework.datalake.config.DataLakeProperties;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;

/**
 * 可视化数据 Service 实现
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class VizDataServiceImpl implements VizDataService {

    private static final long LOCK_WAIT_SECONDS = 0;
    private static final long LOCK_LEASE_SECONDS = 30;

    private final VizDataMapper vizDataMapper;
    private final RedissonClient redissonClient;
    private final DataLakeProperties dataLakeProperties;

    @Override
    public VizDataDO getBySourceIdAndType(String sourceId, String type) {
        return vizDataMapper.selectBySourceIdAndType(sourceId, type);
    }

    @Override
    public VizDataDO createVizDataIfAbsent(VizDataDO vizData) {
        String sourceId = vizData.getSourceId();
        String type = vizData.getType();
        String lockKey = RedisKeyConstants.LOCK_VIZ_DATA_SOURCE_PREFIX + type + ":" + sourceId;
        RLock lock = redissonClient.getLock(lockKey);
        boolean locked = false;
        try {
            locked = lock.tryLock(LOCK_WAIT_SECONDS, LOCK_LEASE_SECONDS, TimeUnit.SECONDS);
            if (!locked) {
                log.warn("[createVizDataIfAbsent][sourceId={}, type={} 获取分布式锁超时]", sourceId, type);
                return vizDataMapper.selectBySourceIdAndType(sourceId, type);
            }
            // 锁内查重
            VizDataDO exists = vizDataMapper.selectBySourceIdAndType(sourceId, type);
            //不可以由成功变为失败
            if (exists != null ){
                if(!(VizConvertStatusEnum.COMPLETED.getStatus().equals(exists.getConvertStatus()) && VizConvertStatusEnum.FAILED.getStatus().equals(vizData.getConvertStatus()))){
                    log.info("[createVizDataIfAbsent][sourceId={}, type={} 已存在，执行更新]", sourceId, type);
                    // 更新已存在记录的字段
                    exists.setVizNo(vizData.getVizNo());
                    exists.setSourceType(vizData.getSourceType());
                    exists.setVizFormat(vizData.getVizFormat());
                    exists.setVizDataPath(vizData.getVizDataPath());
                    exists.setVizDataVersion(vizData.getVizDataVersion());
                    exists.setFileSize(vizData.getFileSize());
                    exists.setConvertTool(vizData.getConvertTool());
                    exists.setConvertConfig(vizData.getConvertConfig());
                    exists.setConvertStatus(vizData.getConvertStatus());
                    exists.setConvertStartTime(vizData.getConvertStartTime());
                    exists.setConvertEndTime(vizData.getConvertEndTime());
                    exists.setPipelineInstanceId(vizData.getPipelineInstanceId());
                    exists.setPipelineTaskId(vizData.getPipelineTaskId());
                    exists.setPipelineInstanceCode(vizData.getPipelineInstanceCode());
                    exists.setUpdateTime(LocalDateTime.now());
                    exists.setUpdater(vizData.getUpdater());
                    vizDataMapper.updateById(exists);
                }
                return exists;
            }
            // 插入新数据
            vizData.setCreateTime(LocalDateTime.now());
            vizDataMapper.insert(vizData);
            return vizData;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            log.error("[createVizDataIfAbsent][sourceId={}, type={} 获取锁被中断]", sourceId, type, e);
            return vizDataMapper.selectBySourceIdAndType(sourceId, type);
        } finally {
            if (locked && lock.isHeldByCurrentThread()) {
                lock.unlock();
            }
        }
    }

    @Override
    public Map<String, List<VizDataDO>> getBySourceIds(List<String> sourceIds) {
        List<VizDataDO> list = vizDataMapper.selectBySourceIds(sourceIds);
        return list.stream()
                .collect(Collectors.groupingBy(VizDataDO::getSourceId));
    }

}
