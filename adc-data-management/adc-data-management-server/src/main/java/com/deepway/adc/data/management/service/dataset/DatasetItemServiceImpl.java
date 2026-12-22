package com.deepway.adc.data.management.service.dataset;

import cn.hutool.core.collection.ListUtil;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetItemBatchAddClipsRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetItemPageReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetItemRemoveReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetItemRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetVersionCreateReqVO;
import com.deepway.adc.data.management.convert.DatasetConvert;
import com.deepway.adc.data.management.dal.dataobject.clip.ArtifactDO;
import com.deepway.adc.data.management.dal.dataobject.clip.ClipDO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetDO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetImportJobDO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetItemDO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetVersionDO;
import com.deepway.adc.data.management.dal.mysql.clip.ArtifactMapper;
import com.deepway.adc.data.management.dal.mysql.clip.ClipMapper;
import com.deepway.adc.data.management.dal.mysql.dataset.DatasetImportJobMapper;
import com.deepway.adc.data.management.dal.mysql.dataset.DatasetItemMapper;
import com.deepway.adc.data.management.dal.mysql.dataset.DatasetMapper;
import com.deepway.adc.data.management.dal.mysql.dataset.DatasetVersionMapper;
import com.deepway.adc.data.management.dal.redis.RedisKeyConstants;
import com.deepway.adc.data.management.enums.dataset.DatasetImportJobStatusEnum;
import com.deepway.adc.data.management.enums.dataset.DatasetItemStatusEnum;
import com.deepway.adc.data.management.enums.dataset.DatasetItemTypeEnum;
import com.deepway.adc.data.management.enums.dataset.DatasetStatusEnum;
import com.deepway.adc.data.management.enums.dataset.DatasetUsageTypeEnum;
import com.deepway.adc.data.management.enums.dataset.DatasetVersionStatusEnum;
import com.deepway.adc.data.management.enums.dataset.DatasetVersionUseTypeEnum;
import com.deepway.adc.data.management.framework.rpc.portal.PortalUserFeignClient;
import com.deepway.adc.data.management.framework.rpc.portal.PortalUserResp;
import com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil;
import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.common.pojo.PageResult;
import lombok.extern.slf4j.Slf4j;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.util.StringUtils;

import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;

import static com.deepway.adc.data.management.enums.ErrorCodeConstants.*;
import static com.deepway.adc.framework.security.core.util.SecurityFrameworkUtils.getLoginUserId;

/**
 * 数据集条目 Service 实现
 */
@Service
@Slf4j
public class DatasetItemServiceImpl implements DatasetItemService {

    private static final long LOCK_WAIT_SECONDS = 5L;
    // 租约 -1：启用 Redisson 看门狗自动续期，锁随 finally/afterCompletion 主动释放，
    // 避免条目写事务耗时超过固定租约导致锁提前过期、互斥窗口被打开
    private static final long LOCK_LEASE_SECONDS = -1L;

    private static final String ITEM_TYPE_CLIP = "CLIP";
    private static final String PROCESS_STATUS_STANDARDIZED = "STANDARDIZED";
    private static final String LIFECYCLE_STATUS_ACTIVE = "ACTIVE";
    private static final String ARTIFACT_TYPE_RAW_SEGMENT = "clip.raw_segment";
    private static final Set<String> ALLOWED_QUALITY = Set.of("PASS", "WARNING");
    /** 送标数据集 PingCode 重叠批量查询批大小 */
    private static final int OVERLAP_QUERY_BATCH_SIZE = 1000;

    private final DatasetItemMapper datasetItemMapper;
    private final DatasetVersionMapper datasetVersionMapper;
    private final DatasetMapper datasetMapper;
    private final ClipMapper clipMapper;
    private final ArtifactMapper artifactMapper;
    private final DatasetImportJobMapper datasetImportJobMapper;
    private final RedissonClient redissonClient;
    private final StringRedisTemplate stringRedisTemplate;
    private final DatasetVersionService datasetVersionService;
    private final PortalUserFeignClient portalUserFeignClient;
    private final DatasetItemService self;

    public DatasetItemServiceImpl(DatasetItemMapper datasetItemMapper,
                                  DatasetVersionMapper datasetVersionMapper,
                                  DatasetMapper datasetMapper,
                                  ClipMapper clipMapper,
                                  ArtifactMapper artifactMapper,
                                  DatasetImportJobMapper datasetImportJobMapper,
                                  RedissonClient redissonClient,
                                  StringRedisTemplate stringRedisTemplate,
                                  DatasetVersionService datasetVersionService,
                                  PortalUserFeignClient portalUserFeignClient,
                                  @Lazy DatasetItemService self) {
        this.datasetItemMapper = datasetItemMapper;
        this.datasetVersionMapper = datasetVersionMapper;
        this.datasetMapper = datasetMapper;
        this.clipMapper = clipMapper;
        this.artifactMapper = artifactMapper;
        this.datasetImportJobMapper = datasetImportJobMapper;
        this.redissonClient = redissonClient;
        this.stringRedisTemplate = stringRedisTemplate;
        this.datasetVersionService = datasetVersionService;
        this.portalUserFeignClient = portalUserFeignClient;
        this.self = self;
    }

    @Override
    public PageResult<DatasetItemRespVO> getItemPage(DatasetItemPageReqVO reqVO) {
        // 单独查询条目前校验归属存在性：数据集删除时条目行不删（随版本失效），
        // 不校验会把已删数据集/版本的孤儿条目原样返回，这里按入参逐级拦截
        if (reqVO.getDatasetId() != null && datasetMapper.selectById(reqVO.getDatasetId()) == null) {
            throw ServiceExceptionUtil.exception(DATASET_NOT_EXISTS, reqVO.getDatasetId());
        }
        if (reqVO.getVersionId() == null) {
            throw ServiceExceptionUtil.exception(VERSION_NOT_EXISTS, (Object) null);
        }
        if (datasetVersionMapper.selectById(reqVO.getVersionId()) == null) {
            throw ServiceExceptionUtil.exception(VERSION_NOT_EXISTS, reqVO.getVersionId());
        }
        PageResult<DatasetItemDO> pageResult = datasetItemMapper.selectPage(reqVO);
        List<DatasetItemRespVO> voList = DatasetConvert.INSTANCE.convertItemList(pageResult.getList());
        fillCreatorNames(voList);
        return new PageResult<>(
                voList,
                pageResult.getTotal() == null ? 0L : pageResult.getTotal()
        );
    }

    @Override
    public List<DatasetItemRespVO> listByVersionId(Long versionId) {
        // 单独查询条目前校验版本存在：数据集删除时版本一并逻辑删除，已删版本的条目不再返回
        DatasetVersionDO version = datasetVersionMapper.selectById(versionId);
        if (version == null) {
            throw ServiceExceptionUtil.exception(VERSION_NOT_EXISTS, versionId);
        }
        List<DatasetItemRespVO> voList = DatasetConvert.INSTANCE.convertItemList(
                datasetItemMapper.selectListByVersionId(versionId));
        fillCreatorNames(voList);
        return voList;
    }

    @Override
    public int removeItems(DatasetItemRemoveReqVO reqVO) {
        DatasetVersionDO version = datasetVersionMapper.selectById(reqVO.getVersionId());
        if (version == null) {
            throw ServiceExceptionUtil.exception(VERSION_NOT_EXISTS, reqVO.getVersionId());
        }
        // 锁加在事务外，且锁序与发布一致（先 dataset 后 items）：
        // dataset 锁挡住挖掘同步/建版本（防止检查通过后新导入任务挂入），
        // items 锁（按 versionId）与发布互斥、挡住导入分页写入
        RLock datasetLock = redissonClient.getLock(
                RedisKeyConstants.LOCK_DATASET_VERSION_PREFIX + version.getDatasetId());
        RLock itemsLock = redissonClient.getLock(
                RedisKeyConstants.LOCK_DATASET_ITEMS_PREFIX + version.getId());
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
            // 锁内重查数据集状态：冻结/归档数据集只读，禁止移除条目
            DatasetDO lockedDataset = datasetMapper.selectById(version.getDatasetId());
            if (lockedDataset != null && DatasetStatusEnum.isReadOnly(lockedDataset.getStatus())) {
                throw ServiceExceptionUtil.exception(DATASET_READ_ONLY, "移除条目");
            }
            // dataset 锁内先判断未完成导入任务：有则友好拒绝（与发布一致，不等待条目锁）。
            // 持 dataset 锁期间挖掘同步无法挂入新任务，检查结果可靠
            DatasetImportJobDO blocking = datasetImportJobMapper.selectBlockingByVersionId(version.getId());
            if (blocking != null) {
                throw ServiceExceptionUtil.exception(ITEM_REMOVE_IMPORT_ACTIVE, buildImportRoundText(blocking));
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
                return self.removeItemsInTx(reqVO);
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
    @Transactional(rollbackFor = Exception.class)
    public int removeItemsInTx(DatasetItemRemoveReqVO reqVO) {
        DatasetVersionDO version = datasetVersionMapper.selectById(reqVO.getVersionId());
        if (version == null) {
            throw ServiceExceptionUtil.exception(VERSION_NOT_EXISTS, reqVO.getVersionId());
        }
        if (!DatasetVersionStatusEnum.BUILDING.getStatus().equals(version.getStatus())) {
            throw ServiceExceptionUtil.exception(VERSION_STATUS_NOT_BUILDING, version.getStatus());
        }
        // 挖掘版本存在未完成导入任务（排队/等待/进行中）时禁止移除：
        // 导入按轮次拉取累计全量 clip，任务跑完后被删条目会被重新加回，移除无效
        DatasetImportJobDO blocking = datasetImportJobMapper.selectBlockingByVersionId(version.getId());
        if (blocking != null) {
            throw ServiceExceptionUtil.exception(ITEM_REMOVE_IMPORT_ACTIVE, buildImportRoundText(blocking));
        }
        // CLIP 条目的 itemNo 即 clipNo，按 clipNo 列表匹配移除
        List<String> clipNos = reqVO.getClipNoList().stream()
                .filter(StringUtils::hasText)
                .distinct()
                .collect(Collectors.toList());
        if (clipNos.isEmpty()) {
            return 0;
        }
        // 物理删除（保持既有口径：条目随版本维护，移除即物理删除）并直接取影响行数，避免逐条 select+delete
        int removed = datasetItemMapper.delete(new com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<DatasetItemDO>()
                .eq(DatasetItemDO::getVersionId, version.getId())
                .in(DatasetItemDO::getItemNo, clipNos));
        if (removed > 0) {
            // 按实际行数回填 item_count，避免 BUILDING 版本计数漂移
            datasetVersionMapper.recalcItemStats(version.getId());
            evictDetailStatisticsCache(version.getId());
        }
        log.info("[removeItems][versionId={}, removed={}]", version.getId(), removed);
        return removed;
    }

    /**
     * 失效数据集详情统计缓存（按版本维度）：条目加入/移除都会影响统计数值
     */
    private void evictDetailStatisticsCache(Long versionId) {
        try {
            stringRedisTemplate.delete(RedisKeyConstants.DATASET_DETAIL_STATISTICS_PREFIX + versionId);
        } catch (Exception e) {
            log.warn("[evictDetailStatisticsCache][失效统计缓存失败, versionId:{}]", versionId, e);
        }
    }

    /**
     * 构建未完成导入任务的轮次描述，如「第3轮导入中（1200/5000）」「第2轮排队等待导入」
     */
    private static String buildImportRoundText(DatasetImportJobDO job) {
        String round = StringUtils.hasText(job.getRound()) ? "第" + job.getRound() + "轮" : "";
        if (DatasetImportJobStatusEnum.RUNNING.getStatus().equals(job.getStatus())) {
            int processed = job.getProcessedCount() == null ? 0 : job.getProcessedCount();
            int total = job.getTotalCount() == null ? 0 : job.getTotalCount();
            return round + "导入中" + (total > 0 ? "（" + processed + "/" + total + "）" : "");
        }
        if (DatasetImportJobStatusEnum.PENDING.getStatus().equals(job.getStatus())) {
            return round + "等待导入";
        }
        return round + "排队等待导入";
    }

    /**
     * 批量填充创建人名称（creator 存登录用户 ID，仿数据集分页的 creatorName 填充）；
     * RPC 失败不影响主流程，creatorName 为空
     */
    private void fillCreatorNames(List<DatasetItemRespVO> items) {
        if (items == null || items.isEmpty()) {
            return;
        }
        Set<Long> userIds = new HashSet<>();
        for (DatasetItemRespVO item : items) {
            Long userId = parseUserId(item.getCreator());
            if (userId != null) {
                userIds.add(userId);
            }
        }
        if (userIds.isEmpty()) {
            return;
        }
        Map<Long, String> nicknameMap = loadUserNicknames(userIds);
        for (DatasetItemRespVO item : items) {
            Long userId = parseUserId(item.getCreator());
            if (userId != null) {
                item.setCreatorName(nicknameMap.get(userId));
            }
        }
    }

    private static Long parseUserId(String creator) {
        if (!StringUtils.hasText(creator)) {
            return null;
        }
        try {
            return Long.valueOf(creator.trim());
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private Map<Long, String> loadUserNicknames(Set<Long> userIds) {
        try {
            CommonResult<List<PortalUserResp>> result = portalUserFeignClient.getUserList(userIds);
            if (result == null || !result.isSuccess() || result.getData() == null) {
                log.warn("[loadUserNicknames][查询用户昵称失败 result={}]", result);
                return new HashMap<>();
            }
            return result.getData().stream()
                    .filter(u -> u.getId() != null)
                    .collect(Collectors.toMap(PortalUserResp::getId,
                            u -> u.getNickname() == null ? "" : u.getNickname(), (a, b) -> a));
        } catch (Exception e) {
            log.warn("[loadUserNicknames][查询用户昵称异常 userIds={}]", userIds, e);
            return new HashMap<>();
        }
    }

    @Override
    public int addItemsByClipNos(Long versionId, List<String> clipNos) {
        return addItemsByClipNos(versionId, clipNos, LOCK_WAIT_SECONDS, LOCK_LEASE_SECONDS, null).getAdded();
    }

    @Override
    public int addItemsByClipNos(Long versionId, List<String> clipNos, Map<String, String> storageUriByClipNo) {
        return addItemsByClipNos(versionId, clipNos, LOCK_WAIT_SECONDS, LOCK_LEASE_SECONDS, storageUriByClipNo).getAdded();
    }

    @Override
    public DatasetItemAddResult addGtItemsByClipNos(Long versionId, List<String> clipNos,
                                                    Map<String, String> storageUriByClipNo,
                                                    Map<String, String> deliveryDateByClipNo) {
        return addItemsByClipNos(versionId, clipNos, LOCK_WAIT_SECONDS, LOCK_LEASE_SECONDS,
                storageUriByClipNo, deliveryDateByClipNo);
    }

    @Override
    public DatasetItemAddResult addItemsByClipNos(Long versionId, List<String> clipNos,
                                                  long lockWaitSeconds, long lockLeaseSeconds) {
        return addItemsByClipNos(versionId, clipNos, lockWaitSeconds, lockLeaseSeconds, null);
    }

    private DatasetItemAddResult addItemsByClipNos(Long versionId, List<String> clipNos,
                                                   long lockWaitSeconds, long lockLeaseSeconds,
                                                   Map<String, String> storageUriByClipNo) {
        return addItemsByClipNos(versionId, clipNos, lockWaitSeconds, lockLeaseSeconds,
                storageUriByClipNo, null);
    }

    private DatasetItemAddResult addItemsByClipNos(Long versionId, List<String> clipNos,
                                                   long lockWaitSeconds, long lockLeaseSeconds,
                                                   Map<String, String> storageUriByClipNo,
                                                   Map<String, String> deliveryDateByClipNo) {
        if (clipNos == null || clipNos.isEmpty()) {
            return new DatasetItemAddResult();
        }
        // 条目锁（按 versionId）：与版本发布（releaseVersion 持同一把锁）互斥，
        // 防止「发布快照/资产写入 → 冻结」窗口内有条目写入游离于已发布资产之外。
        // 锁必须覆盖到事务提交：当前处于调用方事务中时，延迟到事务提交/回滚后再释放，
        // 否则 finally 里解锁时事务尚未提交，发布仍可能读到旧数据
        RLock lock = redissonClient.getLock(
                RedisKeyConstants.LOCK_DATASET_ITEMS_PREFIX + versionId);
        boolean locked;
        try {
            locked = lock.tryLock(lockWaitSeconds, lockLeaseSeconds, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw ServiceExceptionUtil.exception(VERSION_FREEZE_LOCK_INTERRUPTED);
        }
        if (!locked) {
            throw ServiceExceptionUtil.exception(VERSION_FREEZE_LOCK_FAILED);
        }
        boolean releaseAfterCompletion = false;
        try {
            DatasetItemAddResult result = deliveryDateByClipNo == null
                    ? self.addItemsByClipNosInTx(versionId, clipNos, storageUriByClipNo)
                    : self.addGtItemsByClipNosInTx(versionId, clipNos, storageUriByClipNo, deliveryDateByClipNo);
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
            return result;
        } finally {
            if (!releaseAfterCompletion && lock.isHeldByCurrentThread()) {
                lock.unlock();
            }
        }
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public DatasetItemAddResult addItemsByClipNosInTx(Long versionId, List<String> clipNos, Map<String, String> storageUriByClipNo) {
        if (clipNos == null || clipNos.isEmpty()) {
            return new DatasetItemAddResult();
        }
        DatasetVersionDO version = datasetVersionMapper.selectById(versionId);
        if (version == null) {
            throw ServiceExceptionUtil.exception(VERSION_NOT_EXISTS, versionId);
        }
        if (!DatasetVersionStatusEnum.BUILDING.getStatus().equals(version.getStatus())) {
            throw ServiceExceptionUtil.exception(VERSION_STATUS_NOT_BUILDING, version.getStatus());
        }
        // items 锁内复查数据集只读：冻结/归档只翻 dataset.status 不动版本行，
        // 上游 getOrCreateBuildingVersion 的检查在 dataset 锁释放后可能已过期（TOCTOU）
        DatasetDO dataset = datasetMapper.selectById(version.getDatasetId());
        if (dataset != null && DatasetStatusEnum.isReadOnly(dataset.getStatus())) {
            throw ServiceExceptionUtil.exception(DATASET_READ_ONLY, "添加条目");
        }

        List<String> distinctNos = clipNos.stream()
                .filter(StringUtils::hasText)
                .distinct()
                .collect(Collectors.toList());
        if (distinctNos.isEmpty()) {
            return new DatasetItemAddResult();
        }

        List<ClipDO> clips = clipMapper.selectListByClipNos(distinctNos);
        Map<String, ClipDO> clipByNo = new HashMap<>();
        for (ClipDO clip : clips) {
            clipByNo.put(clip.getClipNo(), clip);
        }

        // 送标数据集剔除与 PingCode 切片时间重叠的日常采集 clip（挖掘导入同样走此路径，一并生效）
        Set<Long> pingcodeOverlappedClipIds = Collections.emptySet();
        if (dataset != null && DatasetUsageTypeEnum.ANNOTATION.getType().equalsIgnoreCase(dataset.getUsageType())) {
            pingcodeOverlappedClipIds = findPingcodeOverlappedClipIds(clips);
        }

        // 已存在的 itemNo 去重（ON CONFLICT 再兜底并发，PG 下冲突不会导致事务 aborted）
        List<DatasetItemDO> existsItems =
                datasetItemMapper.selectListByVersionIdAndItemNos(versionId, distinctNos);
        Set<String> existsNos = existsItems.stream()
                .map(DatasetItemDO::getItemNo)
                .collect(Collectors.toSet());

        List<DatasetItemDO> toInsert = new ArrayList<>();
        Map<String, String> failedReason = new LinkedHashMap<>();
        // 创建人取登录用户；无登录态的机器调用（GT 批量添加/挖掘导入任务）为空
        Long loginUserId = getLoginUserId();
        String creator = loginUserId == null ? null : String.valueOf(loginUserId);
        for (String clipNo : distinctNos) {
            if (existsNos.contains(clipNo)) {
                continue;
            }
            ClipDO clip = clipByNo.get(clipNo);
            if (clip == null) {
                failedReason.put(clipNo, "clipNo=" + clipNo + ",reason=not_found");
                continue;
            }
            String validationError = validateClip(clip);
            if (validationError != null) {
                failedReason.put(clipNo, validationError);
                continue;
            }
            if (pingcodeOverlappedClipIds.contains(clip.getId())) {
                failedReason.put(clipNo, "clipNo=" + clipNo + ",reason=pingcode_overlap");
                continue;
            }
            DatasetItemDO item = new DatasetItemDO();
            item.setDatasetId(version.getDatasetId());
            item.setVersionId(versionId);
            item.setItemType(DatasetItemTypeEnum.CLIP.getType());
            item.setItemRefId(clip.getId());
            item.setItemNo(clip.getClipNo());
            item.setItemChecksum(clip.getStandardizationFingerprint());
            item.setStatus(DatasetItemStatusEnum.AVAILABLE.getStatus());
            item.setStorageUri(storageUriByClipNo == null ? null : storageUriByClipNo.get(clipNo));
            item.setCreator(creator);
            toInsert.add(item);
        }

        // 批量查 AVAILABLE clip.raw_segment 产物大小并冗余到条目，供版本大小单表聚合
        if (!toInsert.isEmpty()) {
            Set<Long> clipIds = toInsert.stream()
                    .map(DatasetItemDO::getItemRefId).collect(Collectors.toSet());
            Map<Long, Long> sizeByClipId = artifactMapper
                    .selectAvailableByClipIdsAndType(clipIds, ARTIFACT_TYPE_RAW_SEGMENT)
                    .stream()
                    .filter(a -> a.getClipId() != null && a.getSizeBytes() != null)
                    .collect(Collectors.groupingBy(ArtifactDO::getClipId,
                            Collectors.summingLong(ArtifactDO::getSizeBytes)));
            for (DatasetItemDO item : toInsert) {
                item.setItemSizeBytes(sizeByClipId.getOrDefault(item.getItemRefId(), 0L));
            }
        }

        long batchSize = toInsert.stream()
                .mapToLong(i -> i.getItemSizeBytes() == null ? 0L : i.getItemSizeBytes())
                .sum();
        int added = toInsert.isEmpty() ? 0 : datasetItemMapper.insertBatchIgnoreConflict(toInsert);

        // 三类结果：added=实际新插入；skippedExisting=预查重跳过 + 并发 ON CONFLICT 冲突跳过
        //（distinctNos 内每个 clipNo 恰好落入 新增/已存在/校验失败 之一，故用总数反推）；
        // failed=校验失败
        DatasetItemAddResult result = new DatasetItemAddResult();
        result.setAdded(added);
        result.setSkippedExisting(distinctNos.size() - added - failedReason.size());
        result.setFailed(failedReason.size());
        result.setFailedReason(failedReason);

        String datasetName = dataset == null ? String.valueOf(version.getDatasetId()) : dataset.getName();
        String datasetNo = dataset == null ? "" : dataset.getDatasetNo();
        log.info("[addItemsByClipNos][数据集[{}({})]添加完成, 新增={}, 已存在跳过={}, 校验失败={}, 总数={}]",
                datasetName, datasetNo, result.getAdded(), result.getSkippedExisting(),
                result.getFailed(), distinctNos.size());
        if (!failedReason.isEmpty()) {
            log.warn("[addItemsByClipNos][失败详情={}]", failedReason);
        }
        if (added > 0) {
            if (added == toInsert.size()) {
                // 无冲突：O(1) 增量更新（导入分页高频路径）
                datasetVersionMapper.incrementItemStats(versionId, added, batchSize);
            } else {
                // 发生 ON CONFLICT 跳过（并发加入同一 clip）：全量重算自愈，保证计数准确
                datasetVersionMapper.recalcItemStats(versionId);
            }
            evictDetailStatisticsCache(versionId);
        }
        return result;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public DatasetItemAddResult addGtItemsByClipNosInTx(Long versionId, List<String> clipNos,
                                                        Map<String, String> storageUriByClipNo,
                                                        Map<String, String> deliveryDateByClipNo) {
        // 复用通用条目写入（校验 + 插入 + 版本计数），内部调用直接加入当前事务
        DatasetItemAddResult result = addItemsByClipNosInTx(versionId, clipNos, storageUriByClipNo);
        // 交付日期合并到 payload.delivery_date：按交付日期分组，每组一条 UPDATE，
        // 以 item_ref_id（clip ID）+ item_type='CLIP' 定位条目，新插入与已存在条目统一覆盖；
        // clip 不存在时无匹配行，影响 0 行自然跳过（同批回传通常只有一个日期）
        if (deliveryDateByClipNo != null && !deliveryDateByClipNo.isEmpty()) {
            List<String> clipNosWithDate = deliveryDateByClipNo.keySet().stream()
                    .filter(no -> StringUtils.hasText(deliveryDateByClipNo.get(no)))
                    .map(String::trim).distinct().collect(Collectors.toList());
            if (!clipNosWithDate.isEmpty()) {
                Map<String, Long> clipIdByNo = clipMapper.selectListByClipNos(clipNosWithDate).stream()
                        .collect(Collectors.toMap(ClipDO::getClipNo, ClipDO::getId, (a, b) -> a));
                deliveryDateByClipNo.entrySet().stream()
                        .filter(e -> StringUtils.hasText(e.getValue()) && clipIdByNo.containsKey(e.getKey().trim()))
                        .collect(Collectors.groupingBy(
                                e -> e.getValue().trim(),
                                Collectors.mapping(e -> clipIdByNo.get(e.getKey().trim()), Collectors.toList())))
                        .forEach((deliveryDate, clipIds) ->
                                datasetItemMapper.updateDeliveryDate(versionId, deliveryDate, clipIds));
            }
        }
        return result;
    }

    /**
     * 批量查出与 PingCode 切片时间重叠的日常采集 clip id（SQL 内固定限定 COLLECTION/PINGCODE）
     */
    private Set<Long> findPingcodeOverlappedClipIds(List<ClipDO> clips) {
        Set<Long> overlapped = new HashSet<>();
        for (List<ClipDO> batch : ListUtil.partition(clips, OVERLAP_QUERY_BATCH_SIZE)) {
            List<Long> clipIds = batch.stream().map(ClipDO::getId).collect(Collectors.toList());
            overlapped.addAll(clipMapper.selectOverlappedCollectionClipIds(clipIds));
        }
        return overlapped;
    }

    private static String validateClip(ClipDO clip) {
        if (!PROCESS_STATUS_STANDARDIZED.equalsIgnoreCase(clip.getProcessStatus())) {
            return "clipNo=" + clip.getClipNo() + ",reason=processStatus_invalid,actual=" + clip.getProcessStatus()
                    + ",require=" + PROCESS_STATUS_STANDARDIZED;
        }
        if (!LIFECYCLE_STATUS_ACTIVE.equalsIgnoreCase(clip.getLifecycleStatus())) {
            return "clipNo=" + clip.getClipNo() + ",reason=lifecycleStatus_invalid,actual=" + clip.getLifecycleStatus()
                    + ",require=" + LIFECYCLE_STATUS_ACTIVE;
        }
        // 质检状态校验暂时关闭，允许任意质检状态的clip加入数据集
//        if (!ALLOWED_QUALITY.contains(clip.getQualityStatus() == null ? null : clip.getQualityStatus().toUpperCase())) {
//            return "clipNo=" + clip.getClipNo() + ",reason=qualityStatus_invalid,actual=" + clip.getQualityStatus()
//                    + ",require=PASS/WARNING";
//        }
        return null;
    }

    @Override
    public DatasetItemBatchAddClipsRespVO addClipsToDataset(Long datasetId, List<String> clipNos,
                                                            Boolean publish, String publishUseType) {
        DatasetDO dataset = datasetMapper.selectById(datasetId);
        // 加入即发布前置校验：仿真数据集选择发布时必须指定版本使用类型（非仿真数据集忽略 publishUseType）
        if (Boolean.TRUE.equals(publish) && dataset != null) {
            validatePublishUseType(dataset.getUsageType(), publishUseType);
        }
        DatasetVersionCreateReqVO versionReq = new DatasetVersionCreateReqVO();
        versionReq.setDatasetId(datasetId);
        versionReq.setDescription("手动添加条目");
        // getOrCreateBuildingVersion 内部持数据集版本锁（按 datasetId）：已有 BUILDING 版本则复用，否则新建并复制上一版本条目；
        // addItemsByClipNos 内部持版本条目锁（按 versionId）与发布互斥
        DatasetVersionDO version = datasetVersionService.getOrCreateBuildingVersion(versionReq);
        // 加入即发布前置校验：版本上挂着带自动发布标记的导入任务（创建即发布的轮次）时，
        // 手动加入的条目会被自动发布一并发出，发布完成前禁止加入
        DatasetImportJobDO activeJob = datasetImportJobMapper.selectActiveByVersionId(version.getId());
        if (activeJob != null && Boolean.TRUE.equals(activeJob.getPublish())) {
            throw ServiceExceptionUtil.exception(DATASET_JOIN_BLOCKED_BY_PUBLISH, version.getVersionNo());
        }
        DatasetItemAddResult result = addItemsByClipNos(version.getId(), clipNos,
                LOCK_WAIT_SECONDS, LOCK_LEASE_SECONDS, null);
        DatasetItemBatchAddClipsRespVO respVO = new DatasetItemBatchAddClipsRespVO();
        respVO.setVersionId(version.getId());
        respVO.setAddedCount(result.getAdded());
        respVO.setSkippedExistingCount(result.getSkippedExisting());
        respVO.setFailedCount(result.getFailed());
        respVO.setFailedReasons(result.getFailedReason());
        if (Boolean.TRUE.equals(publish)) {
            if (result.getAdded() + result.getSkippedExisting() <= 0) {
                // 本次无任何条目实际进入版本（全部校验失败/不存在），发布无意义，直接返回原因
                respVO.setPublished(false);
                respVO.setPublishFailedReason("本次无有效新增条目（全部校验失败或不存在），跳过发布");
            } else {
                publishAfterAddIfNeeded(dataset, version.getId(), publishUseType, respVO);
            }
        }
        return respVO;
    }

    private static void validatePublishUseType(String usageType, String publishUseType) {
        if (!DatasetUsageTypeEnum.SIMULATION.getType().equalsIgnoreCase(usageType)) {
            return;
        }
        if (!StringUtils.hasText(publishUseType)
                || DatasetVersionUseTypeEnum.valueOfUseType(publishUseType) == null) {
            throw ServiceExceptionUtil.exception(DATASET_PUBLISH_USE_TYPE_REQUIRED);
        }
    }

    /**
     * 加入即发布：条目已落库，发布失败不回滚，respVO 返回 published=false + 失败原因，可手动重试发布
     */
    private void publishAfterAddIfNeeded(DatasetDO dataset, Long versionId, String publishUseType,
                                         DatasetItemBatchAddClipsRespVO respVO) {
        String useType = dataset != null
                && DatasetUsageTypeEnum.SIMULATION.getType().equalsIgnoreCase(dataset.getUsageType())
                ? publishUseType : null;
        try {
            datasetVersionService.releaseVersion(versionId, useType);
            respVO.setPublished(true);
        } catch (Exception e) {
            log.error("[addClipsToDataset][加入后自动发布失败, datasetId={}, versionId={}]",
                    dataset == null ? null : dataset.getId(), versionId, e);
            respVO.setPublished(false);
            respVO.setPublishFailedReason(e.getMessage());
        }
    }
}
