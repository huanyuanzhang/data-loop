package com.deepway.adc.data.management.service.dataset;

import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetVersionCreateReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetVersionDiffRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetVersionRespVO;
import com.deepway.adc.data.management.convert.DatasetConvert;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetDO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetImportJobDO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetItemDO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetVersionDO;
import com.deepway.adc.data.management.enums.dataset.DatasetImportJobStatusEnum;
import com.deepway.adc.data.management.enums.dataset.DatasetStatusEnum;
import com.deepway.adc.data.management.dal.mysql.dataset.DatasetImportJobMapper;
import com.deepway.adc.data.management.dal.mysql.dataset.DatasetItemMapper;
import com.deepway.adc.data.management.dal.mysql.dataset.DatasetMapper;
import com.deepway.adc.data.management.dal.mysql.dataset.DatasetVersionMapper;
import com.deepway.adc.data.management.dal.redis.RedisKeyConstants;
import com.deepway.adc.data.management.enums.dataset.DatasetSourceTypeEnum;
import com.deepway.adc.data.management.enums.dataset.DatasetUsageTypeEnum;
import com.deepway.adc.data.management.enums.dataset.DatasetVersionPreheatStatusEnum;
import com.deepway.adc.data.management.enums.dataset.DatasetVersionStatusEnum;
import com.deepway.adc.data.management.enums.dataset.DatasetVersionUseTypeEnum;
import com.deepway.adc.data.management.service.dataset.support.DatasetAssetWriter;
import com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Lazy;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;

import static com.deepway.adc.data.management.enums.ErrorCodeConstants.*;

/**
 * 数据集版本 Service 实现
 */
@Service
@Slf4j
@RequiredArgsConstructor
public class DatasetVersionServiceImpl implements DatasetVersionService {

    private static final long LOCK_WAIT_SECONDS = 5L;
    // 租约 -1：启用 Redisson 看门狗自动续期，锁随 finally 主动释放。
    // 发布/废弃持锁区间可能包含 BOS 资产写入等长操作，避免固定租约到期锁提前释放导致条目写入穿插
    private static final long LOCK_LEASE_SECONDS = -1L;

    /**
     * 条目发布日期 pt 的格式（yyyyMMdd，如 20260911）
     */
    private static final DateTimeFormatter PT_DATE_FORMATTER = DateTimeFormatter.ofPattern("yyyyMMdd");

    private final DatasetVersionMapper datasetVersionMapper;
    private final DatasetMapper datasetMapper;
    private final DatasetItemMapper datasetItemMapper;
    private final DatasetImportJobMapper datasetImportJobMapper;
    private final DatasetAssetWriter datasetAssetWriter;
    private final DatasetPreheatService datasetPreheatService;
    private final RedissonClient redissonClient;
    private final StringRedisTemplate stringRedisTemplate;

    /**
     * 自代理：releaseVersion 持锁后经代理调用 finalizeReleaseInTx 以启用事务
     */
    @Autowired
    @Lazy
    private DatasetVersionService self;

    @Override
    public List<DatasetVersionRespVO> listByDatasetId(Long datasetId) {
        List<DatasetVersionDO> list = datasetVersionMapper.selectListByDatasetId(datasetId);
        return DatasetConvert.INSTANCE.convertVersionList(list);
    }

    @Override
    public List<DatasetVersionRespVO> listByMiningTaskId(Long miningTaskId) {
        DatasetDO dataset = datasetMapper.selectBySource(
                DatasetSourceTypeEnum.MINING.getType(), String.valueOf(miningTaskId));
        if (dataset == null) {
            throw ServiceExceptionUtil.exception(DATASET_MINING_TASK_NOT_BOUND, miningTaskId);
        }
        return listByDatasetId(dataset.getId());
    }

    @Override
    public DatasetVersionRespVO getVersion(Long versionId) {
        DatasetVersionDO version = datasetVersionMapper.selectById(versionId);
        if (version == null) {
            throw ServiceExceptionUtil.exception(VERSION_NOT_EXISTS, versionId);
        }
        return DatasetConvert.INSTANCE.convertVersion(version);
    }

    @Override
    public void updateDescription(Long versionId, String description) {
        DatasetVersionDO version = datasetVersionMapper.selectById(versionId);
        if (version == null) {
            throw ServiceExceptionUtil.exception(VERSION_NOT_EXISTS, versionId);
        }
        // 只更新 description 单字段，避免整行更新覆盖 changeSummary / statistics 等其他字段
        DatasetVersionDO update = new DatasetVersionDO();
        update.setId(versionId);
        update.setDescription(description);
        datasetVersionMapper.updateById(update);
        log.info("[updateDescription][版本 {} 变更说明已更新]", versionId);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public DatasetVersionDO createVersion(DatasetVersionCreateReqVO reqVO) {
        // 手动新建版本：已存在 BUILDING 版本视为失败，抛具体原因（不幂等复用）
        return doCreateVersion(reqVO, true, false);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public DatasetVersionDO getOrCreateBuildingVersion(DatasetVersionCreateReqVO reqVO) {
        // 手动加入 clip / 挖掘同步：复制上一版本条目；已存在草稿（BUILDING）则复用（条目累积到当前草稿），
        // 挖掘导入按 clipNo 去重，复制条目自动跳过，仅增量写入新 clip
        return doCreateVersion(reqVO, true, true);
    }

    private DatasetVersionDO doCreateVersion(DatasetVersionCreateReqVO reqVO, boolean copyItems, boolean reuseBuilding) {
        DatasetDO dataset = datasetMapper.selectById(reqVO.getDatasetId());
        if (dataset == null) {
            throw ServiceExceptionUtil.exception(DATASET_NOT_EXISTS, reqVO.getDatasetId());
        }
        String lockKey = RedisKeyConstants.LOCK_DATASET_VERSION_PREFIX + dataset.getId();
        RLock lock = redissonClient.getLock(lockKey);
        boolean locked;
        try {
            locked = lock.tryLock(LOCK_WAIT_SECONDS, LOCK_LEASE_SECONDS, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw ServiceExceptionUtil.exception(VERSION_LOCK_INTERRUPTED);
        }
        if (!locked) {
            throw ServiceExceptionUtil.exception(VERSION_CREATE_LOCK_FAILED);
        }
        // 锁延迟到事务提交/回滚后释放（事务内注册 afterCompletion，同 addItemsByClipNos 模式）：
        // 若在提交前释放，并发请求获锁后看不到未提交的 BUILDING 版本，会基于同一 maxVersionNo 重复建版，
        // 在 (dataset_id, version_no) 唯一索引下表现为裸 DuplicateKeyException。
        // 注册须先于任何 return（含复用 BUILDING 的提前返回），保证整个事务期间锁不脱手
        boolean releaseAfterCompletion = false;
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            releaseAfterCompletion = true;
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCompletion(int status) {
                    if (lock.isHeldByCurrentThread()) {
                        lock.unlock();
                    }
                }
            });
        }
        try {
            // 锁内重查状态：冻结/归档数据集只读，禁止新建版本（含手动加 clip 复用版本）
            DatasetDO lockedDataset = datasetMapper.selectById(dataset.getId());
            if (lockedDataset != null && DatasetStatusEnum.isReadOnly(lockedDataset.getStatus())) {
                throw ServiceExceptionUtil.exception(DATASET_READ_ONLY, "新建版本");
            }
            // 1. BUILDING 互斥：
            //    - 挖掘同步（reuseBuilding=true）：上一轮导入完成后版本仍为 BUILDING，复用该版本继续加入新轮次
            //    - 手动新建版本（reuseBuilding=false）：视为失败，抛出具体原因，不返回草稿版本
            DatasetVersionDO building = datasetVersionMapper.selectBuildingByDatasetId(dataset.getId());
            if (building != null) {
                if (!reuseBuilding) {
                    throw ServiceExceptionUtil.exception(VERSION_CREATE_BUILDING_EXISTS, building.getVersionNo());
                }
                log.info("[createVersion][数据集 {} 复用 BUILDING 版本 versionId={}, versionNo={}]",
                        dataset.getId(), building.getId(), building.getVersionNo());
                return building;
            }

            // 2. 确定源版本（要复制条目）：优先 latestVersionId，否则取版本号最大的非 BUILDING 版本
            //    （含废弃版本：新版本条目基线允许来自废弃版本，不做回退）
            DatasetVersionDO sourceVersion = null;
            if (copyItems) {
                if (dataset.getLatestVersionId() != null) {
                    sourceVersion = datasetVersionMapper.selectById(dataset.getLatestVersionId());
                }
                if (sourceVersion == null) {
                    sourceVersion = datasetVersionMapper.selectByDatasetIdAndMaxVersionNo(dataset.getId());
                }
            }

            // 3. 生成下一版本号（始终基于最新非 BUILDING 版本，不依赖 copyItems）
            DatasetVersionDO maxVersion = datasetVersionMapper.selectByDatasetIdAndMaxVersionNo(dataset.getId());
            String nextVersionNo = nextVersionNo(maxVersion == null ? null : maxVersion.getVersionNo());

            // 4. 创建新版本（BUILDING）
            DatasetVersionDO version = new DatasetVersionDO();
            version.setDatasetId(dataset.getId());
            version.setVersionNo(nextVersionNo);
            version.setStatus(DatasetVersionStatusEnum.BUILDING.getStatus());
            version.setDescription(reqVO.getDescription());
            version.setChangeSummary(reqVO.getChangeSummary());
            version.setMetadata(reqVO.getMetadata());
            version.setItemCount(0);
            version.setTotalSizeBytes(0L);
            // 仿真数据集版本默认未预热：发布为仿真时触发预热（置 PENDING），发布为回灌时置无需预热
            if (DatasetUsageTypeEnum.SIMULATION.getType().equalsIgnoreCase(dataset.getUsageType())) {
                version.setPreheatStatus(DatasetVersionPreheatStatusEnum.NOT_PREHEATED.getStatus());
            }
            datasetVersionMapper.insert(version);

            // 5. 复制源版本条目到新版本（INSERT...SELECT，单条 SQL）
            int copied = 0;
            if (copyItems && sourceVersion != null) {
                copied = datasetItemMapper.copyItemsByVersionId(sourceVersion.getId(), version.getId());
            }

            // 6. 按实际条目回填 itemCount 与 totalSizeBytes（复制条目后两者都可能非 0）
            if (copyItems) {
                datasetVersionMapper.recalcItemStats(version.getId());
                DatasetVersionDO refreshed = datasetVersionMapper.selectById(version.getId());
                version.setItemCount(refreshed.getItemCount());
                version.setTotalSizeBytes(refreshed.getTotalSizeBytes());
            }

            // 7. 更新数据集最新版本 ID
            DatasetDO datasetUpdate = new DatasetDO();
            datasetUpdate.setId(dataset.getId());
            datasetUpdate.setLatestVersionId(version.getId());
            datasetMapper.updateById(datasetUpdate);

            log.info("[createVersion][datasetId={}, versionNo={}, versionId={}, sourceVersionId={}, copiedItems={}, copyItems={}]",
                    dataset.getId(), nextVersionNo, version.getId(),
                    sourceVersion == null ? null : sourceVersion.getId(), copied, copyItems);
            return version;
        } finally {
            if (!releaseAfterCompletion && lock.isHeldByCurrentThread()) {
                lock.unlock();
            }
        }
    }

    @Override
    public DatasetVersionDO releaseVersion(Long versionId, String useType) {
        // 使用类型可选：传值时必须为合法枚举
        if (useType != null && DatasetVersionUseTypeEnum.valueOfUseType(useType) == null) {
            throw ServiceExceptionUtil.exception(VERSION_USE_TYPE_INVALID, useType);
        }
        DatasetVersionDO version = datasetVersionMapper.selectById(versionId);
        if (version == null) {
            throw ServiceExceptionUtil.exception(VERSION_NOT_EXISTS, versionId);
        }
        if (!DatasetVersionStatusEnum.BUILDING.getStatus().equals(version.getStatus())) {
            throw ServiceExceptionUtil.exception(VERSION_STATUS_NOT_BUILDING, version.getStatus());
        }
        DatasetDO dataset = datasetMapper.selectById(version.getDatasetId());
        if (dataset == null) {
            throw ServiceExceptionUtil.exception(DATASET_NOT_EXISTS, version.getDatasetId());
        }
        String lockKey = RedisKeyConstants.LOCK_DATASET_VERSION_PREFIX + dataset.getId();
        RLock lock = redissonClient.getLock(lockKey);
        boolean locked;
        try {
            locked = lock.tryLock(LOCK_WAIT_SECONDS, LOCK_LEASE_SECONDS, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw ServiceExceptionUtil.exception(VERSION_FREEZE_LOCK_INTERRUPTED);
        }
        if (!locked) {
            throw ServiceExceptionUtil.exception(VERSION_FREEZE_LOCK_FAILED);
        }
        try {
            // 锁内重新查询版本状态
            version = datasetVersionMapper.selectById(versionId);
            if (!DatasetVersionStatusEnum.BUILDING.getStatus().equals(version.getStatus())) {
                throw ServiceExceptionUtil.exception(VERSION_STATUS_CHANGED);
            }
            // 仅挖掘导入（MINING）数据集需要校验未完成导入任务；其他来源不会产生导入任务，直接跳过
            String importBlockReason = DatasetSourceTypeEnum.MINING.getType().equalsIgnoreCase(dataset.getSourceType())
                    ? buildImportBlockReason(versionId) : null;
            if (importBlockReason != null) {
                throw ServiceExceptionUtil.exception(VERSION_IMPORT_ACTIVE, importBlockReason);
            }

            // 无活跃导入：再获取条目锁（按 versionId），挡住手动移除/加入条目，
            // 保证「条目计数 → 资产写入 → casFreeze」窗口内没有条目进出
            RLock itemsLock = redissonClient.getLock(
                    RedisKeyConstants.LOCK_DATASET_ITEMS_PREFIX + versionId);
            boolean itemsLocked;
            try {
                itemsLocked = itemsLock.tryLock(LOCK_WAIT_SECONDS, LOCK_LEASE_SECONDS, TimeUnit.SECONDS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw ServiceExceptionUtil.exception(VERSION_FREEZE_LOCK_INTERRUPTED);
            }
            if (!itemsLocked) {
                throw ServiceExceptionUtil.exception(VERSION_FREEZE_LOCK_FAILED);
            }
            try {
                // 等锁期间状态可能变化，锁内复查
                version = datasetVersionMapper.selectById(versionId);
                if (!DatasetVersionStatusEnum.BUILDING.getStatus().equals(version.getStatus())) {
                    throw ServiceExceptionUtil.exception(VERSION_STATUS_CHANGED);
                }
                if (version.getItemCount() == null || version.getItemCount() <= 0) {
                    throw ServiceExceptionUtil.exception(VERSION_NO_ITEMS);
                }

                // 发布时间在此刻确定：先写入 version 内存对象供 manifest.json 使用，
                // 再传给 finalizeReleaseInTx 回填 DB release_time，保证资产文件与 DB 时间一致
                LocalDateTime releaseTime = LocalDateTime.now();
                version.setReleaseTime(releaseTime);

                // 生成资产文件并上传 BOS（内部按批次加载条目，避免大版本内存溢出）
                DatasetAssetWriter.WriteResult writeResult =
                        datasetAssetWriter.write(dataset, version);

                // 发布收尾三写（casFreeze + pt 回填 + latestVersionId）同事务提交，消除崩溃中间态；
                // BOS 上传已在事务外完成。锁在 finally 释放在事务提交之后，锁完整覆盖事务
                self.finalizeReleaseInTx(versionId, dataset.getId(), writeResult, releaseTime, useType);

                log.info("[freezeVersion][versionId={}, itemCount={}, totalSize={}]",
                        versionId, writeResult.getItemCount(), writeResult.getTotalSizeBytes());
                DatasetVersionDO released = datasetVersionMapper.selectById(versionId);
                // 仿真数据集且使用类型为仿真时，发布后异步触发仿真平台预热（旁路，失败不影响发布结果）
                if (DatasetUsageTypeEnum.SIMULATION.getType().equalsIgnoreCase(dataset.getUsageType())
                        && DatasetVersionUseTypeEnum.SIMULATION.getType().equalsIgnoreCase(useType)) {
                    try {
                        datasetPreheatService.triggerPreheatAsync(released, dataset.getDatasetNo());
                    } catch (Exception e) {
                        log.error("[releaseVersion][触发仿真预热失败, versionId={}, datasetNo={}]",
                                versionId, dataset.getDatasetNo(), e);
                    }
                }
                return released;
            } finally {
                if (itemsLock.isHeldByCurrentThread()) {
                    itemsLock.unlock();
                }
            }
        } finally {
            if (lock.isHeldByCurrentThread()) {
                lock.unlock();
            }
        }
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void finalizeReleaseInTx(Long versionId, Long datasetId,
                                    DatasetAssetWriter.WriteResult writeResult, LocalDateTime freezeTime,
                                    String useType) {
        // CAS BUILDING -> RELEASED 并回填冻结字段；与 pt 回填、latestVersionId 同事务，
        // 任一步失败整体回滚，版本保持 BUILDING 可重试
        int affected = datasetVersionMapper.casFreeze(versionId,
                writeResult.getItemCount(),
                writeResult.getTotalSizeBytes(),
                writeResult.getManifestUri(),
                writeResult.getManifestChecksum(),
                writeResult.getStatisticsJson(),
                freezeTime,
                useType);
        if (affected == 0) {
            throw ServiceExceptionUtil.exception(VERSION_STATUS_CHANGED);
        }

        // 发布即回填条目 pt（发布日期 yyyyMMdd），仅填空值：复制自已发布版本的条目沿用原 pt 不覆盖
        datasetItemMapper.updatePtByVersionId(versionId, freezeTime.format(PT_DATE_FORMATTER));

        // 仿真数据集发布为回灌使用类型时无需预热，直接置为无需预热（与发布同事务）
        if (DatasetVersionUseTypeEnum.REPLAY.getType().equalsIgnoreCase(useType)) {
            DatasetDO releasedDataset = datasetMapper.selectById(datasetId);
            if (releasedDataset != null
                    && DatasetUsageTypeEnum.SIMULATION.getType().equalsIgnoreCase(releasedDataset.getUsageType())) {
                DatasetVersionDO preheatUpdate = new DatasetVersionDO();
                preheatUpdate.setId(versionId);
                preheatUpdate.setPreheatStatus(DatasetVersionPreheatStatusEnum.NOT_REQUIRED.getStatus());
                datasetVersionMapper.updateById(preheatUpdate);
            }
        }

        // 更新数据集最新版本 ID（冻结即发布，latestVersionId 指向该版本；建版本时已指向，此处为防御性重写）
        DatasetDO datasetUpdate = new DatasetDO();
        datasetUpdate.setId(datasetId);
        datasetUpdate.setLatestVersionId(versionId);
        datasetMapper.updateById(datasetUpdate);

        // 发布改变了版本统计（statistics 快照 + pt 回填），失效详情统计缓存
        evictDetailStatisticsCache(versionId);
    }

    /**
     * 失效数据集详情统计缓存（按版本维度）
     */
    private void evictDetailStatisticsCache(Long versionId) {
        try {
            stringRedisTemplate.delete(RedisKeyConstants.DATASET_DETAIL_STATISTICS_PREFIX + versionId);
        } catch (Exception e) {
            log.warn("[evictDetailStatisticsCache][失效统计缓存失败, versionId:{}]", versionId, e);
        }
    }

    /**
     * 构建挖掘导入阻塞发布的具体原因：优先 RUNNING（带进度），否则 PENDING/QUEUED
     */
    private String buildImportBlockReason(Long versionId) {
        DatasetImportJobDO blocking = datasetImportJobMapper.selectBlockingByVersionId(versionId);
        if (blocking == null) {
            return null;
        }
        String round = blocking.getRound() != null && !blocking.getRound().isEmpty()
                ? "第" + blocking.getRound() + "轮" : "";
        String detail;
        if (DatasetImportJobStatusEnum.RUNNING.getStatus().equals(blocking.getStatus())) {
            int processed = blocking.getProcessedCount() == null ? 0 : blocking.getProcessedCount();
            int total = blocking.getTotalCount() == null ? 0 : blocking.getTotalCount();
            detail = round + "导入中" + (total > 0 ? "（" + processed + "/" + total + "）" : "");
        } else if (DatasetImportJobStatusEnum.PENDING.getStatus().equals(blocking.getStatus())) {
            detail = round + "等待导入";
        } else {
            detail = round + "排队等待导入";
        }
        long queuedCount = datasetImportJobMapper.countQueuedByVersionId(versionId);
        if (queuedCount > 0) {
            detail += "，另有" + queuedCount + "个轮次排队中";
        }
        return detail;
    }

    @Override
    public DatasetVersionDO deprecateVersion(Long versionId) {
        DatasetVersionDO version = datasetVersionMapper.selectById(versionId);
        if (version == null) {
            throw ServiceExceptionUtil.exception(VERSION_NOT_EXISTS, versionId);
        }
        // 锁序与发布/移除一致：先 dataset 锁（挡住新建版本/挖掘同步入队），再 items 锁（按 versionId，
        // 与 addItemsByClipNos/removeItems/导入分页写入同一把），保证废弃期间没有条目加入/移除
        RLock datasetLock = redissonClient.getLock(
                RedisKeyConstants.LOCK_DATASET_VERSION_PREFIX + version.getDatasetId());
        RLock itemsLock = redissonClient.getLock(
                RedisKeyConstants.LOCK_DATASET_ITEMS_PREFIX + versionId);
        boolean datasetLocked;
        try {
            datasetLocked = datasetLock.tryLock(LOCK_WAIT_SECONDS, LOCK_LEASE_SECONDS, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw ServiceExceptionUtil.exception(VERSION_FREEZE_LOCK_INTERRUPTED);
        }
        if (!datasetLocked) {
            throw ServiceExceptionUtil.exception(VERSION_FREEZE_LOCK_FAILED);
        }
        try {
            // 仅挖掘导入（MINING）数据集需要校验未完成导入任务；其他来源不会产生导入任务，直接跳过。
            // 条目锁优先让给导入写入（与发布一致），避免导入到一半的版本被废弃
            DatasetDO dataset = datasetMapper.selectById(version.getDatasetId());
            String importBlockReason = dataset != null
                    && DatasetSourceTypeEnum.MINING.getType().equalsIgnoreCase(dataset.getSourceType())
                    ? buildImportBlockReason(versionId) : null;
            if (importBlockReason != null) {
                throw ServiceExceptionUtil.exception(VERSION_DEPRECATE_IMPORT_ACTIVE, importBlockReason);
            }
            boolean itemsLocked;
            try {
                itemsLocked = itemsLock.tryLock(LOCK_WAIT_SECONDS, LOCK_LEASE_SECONDS, TimeUnit.SECONDS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw ServiceExceptionUtil.exception(VERSION_FREEZE_LOCK_INTERRUPTED);
            }
            if (!itemsLocked) {
                throw ServiceExceptionUtil.exception(VERSION_FREEZE_LOCK_FAILED);
            }
            try {
                // 等锁期间状态可能变化，锁内复查
                DatasetVersionDO locked = datasetVersionMapper.selectById(versionId);
                if (locked == null) {
                    throw ServiceExceptionUtil.exception(VERSION_NOT_EXISTS, versionId);
                }
                if (DatasetVersionStatusEnum.DEPRECATED.getStatus().equalsIgnoreCase(locked.getStatus())) {
                    return locked; // 幂等：已废弃直接返回
                }
                // 状态单向流转：BUILDING 才能发布，发布后才能废弃
                if (!DatasetVersionStatusEnum.RELEASED.getStatus().equalsIgnoreCase(locked.getStatus())) {
                    throw ServiceExceptionUtil.exception(VERSION_DEPRECATE_STATUS_INVALID, locked.getStatus());
                }
                // 先重写 BOS manifest.json 状态为 DEPRECATED 并取回新 checksum；
                // BOS 失败则废弃整体失败（DB 未动可重试），DB 更新失败时 manifest 已改、重试幂等自愈
                String newManifestChecksum = null;
                if (dataset != null) {
                    locked.setStatus(DatasetVersionStatusEnum.DEPRECATED.getStatus());
                    newManifestChecksum = datasetAssetWriter.updateManifestStatus(dataset, locked);
                }
                DatasetVersionDO update = new DatasetVersionDO();
                update.setId(versionId);
                update.setStatus(DatasetVersionStatusEnum.DEPRECATED.getStatus());
                update.setManifestChecksum(newManifestChecksum);
                datasetVersionMapper.updateById(update);
                log.info("[deprecateVersion][versionId={}]", versionId);
                return datasetVersionMapper.selectById(versionId);
            } finally {
                if (itemsLock.isHeldByCurrentThread()) {
                    itemsLock.unlock();
                }
            }
        } finally {
            if (datasetLock.isHeldByCurrentThread()) {
                datasetLock.unlock();
            }
        }
    }

    @Override
    public DatasetVersionDiffRespVO diffVersions(Long versionId1, Long versionId2) {
        if (versionId1 == null || versionId2 == null) {
            throw ServiceExceptionUtil.exception(VERSION_COMPARE_ID_REQUIRED);
        }
        DatasetVersionDO v1 = datasetVersionMapper.selectById(versionId1);
        DatasetVersionDO v2 = datasetVersionMapper.selectById(versionId2);
        if (v1 == null) {
            throw ServiceExceptionUtil.exception(VERSION_NOT_EXISTS, versionId1);
        }
        if (v2 == null) {
            throw ServiceExceptionUtil.exception(VERSION_NOT_EXISTS, versionId2);
        }
        if (!v1.getDatasetId().equals(v2.getDatasetId())) {
            throw ServiceExceptionUtil.exception(VERSION_COMPARE_DIFF_DATASET);
        }

        List<DatasetItemDO> items1 = datasetItemMapper.selectListByVersionId(versionId1);
        List<DatasetItemDO> items2 = datasetItemMapper.selectListByVersionId(versionId2);

        Map<String, DatasetItemDO> map1 = items1.stream()
                .collect(Collectors.toMap(DatasetItemDO::getItemNo, i -> i, (a, b) -> a));
        Map<String, DatasetItemDO> map2 = items2.stream()
                .collect(Collectors.toMap(DatasetItemDO::getItemNo, i -> i, (a, b) -> a));

        List<DatasetVersionDiffRespVO.DiffItem> addedItems = new ArrayList<>();
        List<DatasetVersionDiffRespVO.DiffItem> removedItems = new ArrayList<>();
        int unchanged = 0;

        // v2 有但 v1 没有 = 新增
        for (DatasetItemDO item : items2) {
            if (!map1.containsKey(item.getItemNo())) {
                addedItems.add(toDiffItem(item));
            } else {
                unchanged++;
            }
        }
        // v1 有但 v2 没有 = 移除
        for (DatasetItemDO item : items1) {
            if (!map2.containsKey(item.getItemNo())) {
                removedItems.add(toDiffItem(item));
            }
        }

        DatasetVersionDiffRespVO resp = new DatasetVersionDiffRespVO();
        resp.setVersionId1(versionId1);
        resp.setVersionId2(versionId2);
        resp.setTotalCount1(items1.size());
        resp.setTotalCount2(items2.size());
        resp.setAddedCount(addedItems.size());
        resp.setRemovedCount(removedItems.size());
        resp.setUnchangedCount(unchanged);
        resp.setAddedItems(addedItems);
        resp.setRemovedItems(removedItems);
        return resp;
    }

    private static DatasetVersionDiffRespVO.DiffItem toDiffItem(DatasetItemDO item) {
        DatasetVersionDiffRespVO.DiffItem diff = new DatasetVersionDiffRespVO.DiffItem();
        diff.setItemId(item.getId());
        diff.setItemNo(item.getItemNo());
        diff.setItemType(item.getItemType());
        return diff;
    }

    /**
     * 根据最大版本号生成下一个版本号：v1, v2, ...
     */
    private static String nextVersionNo(String maxVersionNo) {
        if (maxVersionNo == null || maxVersionNo.isEmpty()) {
            return "v1";
        }
        String digits = maxVersionNo.toLowerCase().startsWith("v")
                ? maxVersionNo.substring(1)
                : maxVersionNo;
        int next;
        try {
            next = Integer.parseInt(digits) + 1;
        } catch (NumberFormatException e) {
            log.warn("[nextVersionNo][无法解析版本号 {}，回退为 v1]", maxVersionNo);
            next = 1;
        }
        return "v" + next;
    }
}
