package com.deepway.adc.data.management.service.dataset;

import cn.hutool.core.collection.ListUtil;
import cn.hutool.core.util.StrUtil;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetCreateReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetPreviewClipVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetPreviewOverviewReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetPreviewOverviewRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetPreviewPageReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetPreviewPageRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetDetailStatisticsRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetGtInfoRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetGtItemBatchAddReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetGtItemBatchAddRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetItemClipCursorRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetItemSimpleRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetJoinCandidateRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetPageReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetSimplePageReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetSimpleRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetSimpleVersionRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetStatisticsRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetVersionCreateReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.MiningTaskCandidateRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.MiningTaskDatasetRespVO;
import com.deepway.adc.data.management.convert.ClipDataConvert;
import com.deepway.adc.data.management.convert.DatasetConvert;
import com.deepway.adc.data.management.convert.TagDistConvert;
import com.deepway.adc.data.management.service.clip.ClipService;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.deepway.adc.data.management.service.dataset.support.DatasetAssetWriter;
import com.deepway.adc.data.management.service.dataset.support.DatasetNoGenerator;
import com.deepway.adc.data.management.dal.dataobject.clip.ArtifactDO;
import com.deepway.adc.data.management.dal.dataobject.clip.ClipDO;
import com.deepway.adc.data.management.enums.clip.ClipSourceTypeEnum;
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
import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONObject;
import com.deepway.adc.data.management.enums.dataset.*;
import com.deepway.adc.data.management.framework.datalake.config.DataLakeProperties;
import com.deepway.adc.data.management.framework.rpc.mining.MiningClipPageResp;
import com.deepway.adc.data.management.framework.rpc.mining.MiningLatestRoundResp;
import com.deepway.adc.data.management.framework.rpc.mining.MiningPlatformFeignClient;
import com.deepway.adc.data.management.framework.rpc.mining.MiningPlatformResult;
import com.deepway.adc.data.management.framework.rpc.mining.MiningRoundDetailResp;
import com.deepway.adc.data.management.framework.rpc.mining.MiningTaskPageResp;
import com.deepway.adc.data.management.framework.rpc.mining.MiningTaskResp;
import com.deepway.adc.data.management.framework.rpc.tagdist.TagDistFeignClient;
import com.deepway.adc.data.management.framework.rpc.tagdist.TagDetailItemResp;
import com.deepway.adc.data.management.framework.rpc.tagdist.TagKeyItemResp;
import com.deepway.adc.data.management.framework.rpc.tagdist.TagDistItemResp;
import com.deepway.adc.data.management.framework.rpc.tagdist.TagDistResultResp;
import com.deepway.adc.data.management.framework.rpc.tagdist.TagPageData;
import com.deepway.adc.data.management.framework.rpc.tagdist.TagPageResultResp;
import com.deepway.adc.data.management.framework.rpc.tagdist.TagOverviewItemResp;
import com.deepway.adc.data.management.framework.rpc.tagdist.TagOverviewResultResp;
import com.deepway.adc.data.management.controller.admin.dataset.vo.TagKeyDetailRespVO;
import com.deepway.adc.data.management.framework.rpc.portal.PortalUserFeignClient;
import com.deepway.adc.data.management.framework.rpc.portal.PortalUserResp;
import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.common.exception.ServiceException;
import com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.security.core.LoginUser;
import com.deepway.adc.framework.tenant.core.aop.TenantIgnore;
import com.deepway.adc.framework.tenant.core.context.TenantContextHolder;
import com.deepway.adc.framework.tenant.core.util.TenantUtils;
import lombok.extern.slf4j.Slf4j;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import org.springframework.context.annotation.Lazy;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.util.StringUtils;

import java.time.Duration;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.Collectors;

import static com.deepway.adc.data.management.enums.ErrorCodeConstants.*;
import static com.deepway.adc.framework.security.core.util.SecurityFrameworkUtils.getLoginUser;
import static com.deepway.adc.framework.security.core.util.SecurityFrameworkUtils.getLoginUserId;

/**
 * 数据集 Service 实现
 */
@Service
@Slf4j
public class DatasetServiceImpl implements DatasetService {

    private static final long LOCK_WAIT_SECONDS = 0L;
    private static final long LOCK_LEASE_SECONDS = -1;
    /** 预览接口从挖掘平台拉取 clipNo 的分页大小 */
    private static final int PREVIEW_FETCH_PAGE_SIZE = 500;
    /** 预览接口批量查询 clip / artifact 的批大小 */
    private static final int PREVIEW_BATCH_SIZE = 500;
    /** 送标预览/加入 PingCode 重叠批量查询批大小 */
    private static final int OVERLAP_QUERY_BATCH_SIZE = 1000;
    /** 详情统计缓存 TTL：发布/条目变更时主动失效，TTL 仅兜底 */
    private static final Duration DETAIL_STATISTICS_CACHE_TTL = Duration.ofMinutes(30);

    private static final int DATASET_CLIP_CURSOR_DEFAULT_LIMIT = 1000;
    private static final int DATASET_CLIP_CURSOR_MAX_LIMIT = 5000;
    /** 标签总览外部接口分页参数不暴露给前端：服务端按页循环拉全量后再返回 */
    private static final int TAG_OVERVIEW_PAGE_SIZE = 200;
    /** 标签统计外部接口分页拉取的最大页数兜底，避免外部 totalNum 异常时无限翻页 */
    private static final int TAG_DIST_MAX_PAGES = 200;
    /** 标签 KEY 统计接口分页大小 */
    private static final int TAG_KEYS_PAGE_SIZE = 1000;
    /** 标签明细接口分页大小 */
    private static final int TAG_DETAIL_PAGE_SIZE = 10000;
    /** 标签统计接口 tag_code 固定传 ALL：全量标签 */
    private static final String TAG_CODE_ALL = "ALL";
    /** 标签统计行 stat_level=TOTAL：汇总行，排序时固定置尾 */
    private static final String TAG_STAT_LEVEL_TOTAL = "TOTAL";
    /** 未绑定挖掘任务候选列表：过滤掉已绑定后最多返回的条数 */
    private static final int MINING_CANDIDATE_LIMIT = 1000;
    /** 挖掘平台分页拉取页大小 */
    private static final int MINING_CANDIDATE_PAGE_SIZE = 100;
    /** 分页扫描的最大页数兜底，避免已绑定任务极多时无限翻页 */
    private static final int MINING_CANDIDATE_MAX_PAGES = 200;
    /** 已完成挖掘任务状态过滤 */
    private static final String MINING_TASK_DONE_STATUS = "DONE";
    /** 单个 clip 标准时长（秒） */
    private static final long CLIP_DURATION_SECONDS = 30L;
    /** 自动编号创建撞号时的最大尝试次数 */
    private static final int MAX_DATASET_NO_RETRY = 5;

    private final DatasetMapper datasetMapper;
    private final DatasetVersionMapper datasetVersionMapper;
    private final DatasetVersionService datasetVersionService;
    private final DatasetItemService datasetItemService;
    private final DatasetImportService datasetImportService;
    private final MiningPlatformFeignClient miningPlatformFeignClient;
    private final TagDistFeignClient tagDistFeignClient;
    private final PortalUserFeignClient portalUserFeignClient;
    private final RedissonClient redissonClient;
    private final StringRedisTemplate stringRedisTemplate;
    private final DatasetNoGenerator datasetNoGenerator;
    private final ClipMapper clipMapper;
    private final ClipService clipService;
    private final ArtifactMapper artifactMapper;
    private final DatasetItemMapper datasetItemMapper;
    private final DatasetImportJobMapper datasetImportJobMapper;
    private final DatasetService self;
    private final DataLakeProperties dataLakeProperties;
    private final DatasetAssetWriter datasetAssetWriter;

    public DatasetServiceImpl(DatasetMapper datasetMapper,
                              DatasetVersionMapper datasetVersionMapper,
                              DatasetVersionService datasetVersionService,
                              DatasetItemService datasetItemService,
                              DatasetImportService datasetImportService,
                              MiningPlatformFeignClient miningPlatformFeignClient,
                              TagDistFeignClient tagDistFeignClient,
                              PortalUserFeignClient portalUserFeignClient,
                              RedissonClient redissonClient,
                              StringRedisTemplate stringRedisTemplate,
                              ClipMapper clipMapper,
                              ClipService clipService,
                              ArtifactMapper artifactMapper,
                              DatasetItemMapper datasetItemMapper,
                              DatasetImportJobMapper datasetImportJobMapper,
                              DatasetNoGenerator datasetNoGenerator,
                              DataLakeProperties dataLakeProperties,
                              DatasetAssetWriter datasetAssetWriter,
                              @Lazy DatasetService self) {
        this.datasetMapper = datasetMapper;
        this.datasetVersionMapper = datasetVersionMapper;
        this.datasetVersionService = datasetVersionService;
        this.datasetItemService = datasetItemService;
        this.datasetImportService = datasetImportService;
        this.miningPlatformFeignClient = miningPlatformFeignClient;
        this.tagDistFeignClient = tagDistFeignClient;
        this.portalUserFeignClient = portalUserFeignClient;
        this.redissonClient = redissonClient;
        this.stringRedisTemplate = stringRedisTemplate;
        this.clipMapper = clipMapper;
        this.clipService = clipService;
        this.artifactMapper = artifactMapper;
        this.datasetItemMapper = datasetItemMapper;
        this.datasetImportJobMapper = datasetImportJobMapper;
        this.datasetNoGenerator = datasetNoGenerator;
        this.dataLakeProperties = dataLakeProperties;
        this.datasetAssetWriter = datasetAssetWriter;
        this.self = self;
    }

    @Override
    public DatasetDO createDataset(DatasetCreateReqVO reqVO) {
        // 新建即发布前置校验：仿真数据集选择发布时必须指定版本使用类型
        validatePublishUseType(reqVO.getUsageType(), reqVO.getPublish(), reqVO.getPublishUseType());
        boolean mining = DatasetSourceTypeEnum.MINING.getType().equalsIgnoreCase(reqVO.getSourceType());
        if (mining) {
            if (!StringUtils.hasText(reqVO.getSourceRefId())) {
                throw ServiceExceptionUtil.exception(DATASET_SOURCE_REF_ID_REQUIRED);
            }
            // MINING 来源：按挖掘任务加分布式锁，保证同一挖掘任务串行创建（锁在事务外，避免锁内提交竞态）；
            // 发布随导入任务走：导入完成后自动发布
            return createDatasetWithLock(RedisKeyConstants.LOCK_DATASET_CREATE_SOURCE_PREFIX
                    + DatasetSourceTypeEnum.MINING.getType() + ":" + reqVO.getSourceRefId(), reqVO);
        }
        DatasetDO dataset;
        // GT 数据集：taskType 必填，按任务类型加分布式锁，保证同一 taskType 串行创建
        if (DatasetUsageTypeEnum.GT.getType().equalsIgnoreCase(reqVO.getUsageType())) {
            if (!StringUtils.hasText(reqVO.getTaskType())) {
                throw ServiceExceptionUtil.exception(DATASET_GT_TASK_TYPE_REQUIRED);
            }
            dataset = createDatasetWithLock(RedisKeyConstants.LOCK_DATASET_CREATE_GT_TASK_PREFIX
                    + reqVO.getTaskType(), reqVO);
        } else {
            dataset = createDatasetWithRetry(reqVO);
        }
        publishAfterCreateIfNeeded(reqVO, dataset);
        return dataset;
    }

    /**
     * 新建即发布：数据集/版本/条目事务已提交后执行发布；发布失败不回滚已创建的数据集，
     * 抛业务异常带出 versionNo 供用户手动重试发布
     */
    private void publishAfterCreateIfNeeded(DatasetCreateReqVO reqVO, DatasetDO dataset) {
        if (!Boolean.TRUE.equals(reqVO.getPublish())) {
            return;
        }
        String useType = resolvePublishUseType(dataset.getUsageType(), reqVO.getPublishUseType());
        try {
            datasetVersionService.releaseVersion(dataset.getLatestVersionId(), useType);
        } catch (Exception e) {
            DatasetVersionDO version = dataset.getLatestVersionId() == null ? null
                    : datasetVersionMapper.selectById(dataset.getLatestVersionId());
            log.error("[createDataset][新建即发布失败, datasetNo={}, versionId={}]",
                    dataset.getDatasetNo(), dataset.getLatestVersionId(), e);
            throw ServiceExceptionUtil.exception(DATASET_CREATE_PUBLISH_FAILED,
                    version == null ? null : version.getVersionNo(), e.getMessage());
        }
    }

    private static void validatePublishUseType(String usageType, Boolean publish, String publishUseType) {
        if (!Boolean.TRUE.equals(publish)
                || !DatasetUsageTypeEnum.SIMULATION.getType().equalsIgnoreCase(usageType)) {
            return;
        }
        if (!StringUtils.hasText(publishUseType)
                || DatasetVersionUseTypeEnum.valueOfUseType(publishUseType) == null) {
            throw ServiceExceptionUtil.exception(DATASET_PUBLISH_USE_TYPE_REQUIRED);
        }
    }

    private static String resolvePublishUseType(String usageType, String publishUseType) {
        // 仅仿真数据集随发布指定使用类型（触发预热等），其余数据集忽略该字段
        return DatasetUsageTypeEnum.SIMULATION.getType().equalsIgnoreCase(usageType) ? publishUseType : null;
    }

    private DatasetDO createDatasetWithLock(String lockKey, DatasetCreateReqVO reqVO) {
        RLock lock = redissonClient.getLock(lockKey);
        boolean locked;
        try {
            locked = lock.tryLock(LOCK_WAIT_SECONDS, LOCK_LEASE_SECONDS, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw ServiceExceptionUtil.exception(DATASET_CREATE_LOCK_INTERRUPTED);
        }
        if (!locked) {
            throw ServiceExceptionUtil.exception(DATASET_CREATE_LOCK_FAILED);
        }
        try {
            return createDatasetWithRetry(reqVO);
        } finally {
            if (lock.isHeldByCurrentThread()) {
                lock.unlock();
            }
        }
    }

    /**
     * 创建数据集，插入唯一键冲突在事务外处理（PG 下事务已被冲突异常中断，回滚后此处查询才合法）：
     * 显式编号不重试，精确诊断编号/名称冲突；自动编号时名称冲突不重试；
     * 编号撞号则等待 1 秒跨过秒级时间戳后整事务重试，编号由生成器自然产生下一秒新号
     */
    private DatasetDO createDatasetWithRetry(DatasetCreateReqVO reqVO) {
        boolean autoNo = !StringUtils.hasText(reqVO.getDatasetNo());
        DuplicateKeyException last = null;
        for (int attempt = 1; attempt <= MAX_DATASET_NO_RETRY; attempt++) {
            try {
                return self.createDatasetInTransaction(reqVO);
            } catch (DuplicateKeyException e) {
                last = e;
                if (!autoNo) {
                    throwDatasetNoOrNameExists(reqVO.getDatasetNo(), reqVO.getName());
                    throw e;
                }
                if (datasetMapper.selectByName(reqVO.getName()) != null) {
                    throw ServiceExceptionUtil.exception(DATASET_NAME_EXISTS, reqVO.getName());
                }
                log.warn("[createDatasetWithRetry] datasetNo 撞号（attempt {}），等待 1 秒后重试", attempt);
                try {
                    TimeUnit.SECONDS.sleep(1);
                } catch (InterruptedException ie) {
                    Thread.currentThread().interrupt();
                    throw ServiceExceptionUtil.exception(DATASET_CREATE_INTERRUPTED);
                }
            }
        }
        throw last;
    }

    private void throwDatasetNoOrNameExists(String datasetNo, String name) {
        if (datasetMapper.selectByDatasetNo(datasetNo) != null) {
            throw ServiceExceptionUtil.exception(DATASET_NO_EXISTS, datasetNo);
        }
        if (datasetMapper.selectByName(name) != null) {
            throw ServiceExceptionUtil.exception(DATASET_NAME_EXISTS, name);
        }
        // 编号/名称均未命中：其他唯一键冲突，不抛，由调用方原样抛出 DuplicateKeyException
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public DatasetDO createDatasetInTransaction(DatasetCreateReqVO reqVO) {
        // datasetNo 为空时自动生成，不参与前置查重
        boolean autoDatasetNo = !StringUtils.hasText(reqVO.getDatasetNo());
        if (!autoDatasetNo && datasetMapper.selectByDatasetNo(reqVO.getDatasetNo()) != null) {
            throw ServiceExceptionUtil.exception(DATASET_NO_EXISTS, reqVO.getDatasetNo());
        }
        if (datasetMapper.selectByName(reqVO.getName()) != null) {
            throw ServiceExceptionUtil.exception(DATASET_NAME_EXISTS, reqVO.getName());
        }

        // GT 数据集：taskType 必填，且一个任务类型仅允许创建一个 GT 数据集（跨租户唯一，锁内二次校验，拦截并发重复创建）
        if (DatasetUsageTypeEnum.GT.getType().equalsIgnoreCase(reqVO.getUsageType())) {
            if (!StringUtils.hasText(reqVO.getTaskType())) {
                throw ServiceExceptionUtil.exception(DATASET_GT_TASK_TYPE_REQUIRED);
            }
            // 跨租户判重：忽略租户拦截查询
            DatasetDO existsByGtTaskType = TenantUtils.executeIgnore(() -> datasetMapper.selectByUsageTypeAndTaskType(
                    DatasetUsageTypeEnum.GT.getType(), reqVO.getTaskType()));
            if (existsByGtTaskType != null) {
                throw ServiceExceptionUtil.exception(DATASET_GT_TASK_TYPE_EXISTS,
                        reqVO.getTaskType(), existsByGtTaskType.getDatasetNo());
            }
        }

        // MINING 来源：先校验挖掘任务最新轮次状态，通过后才落库
        MiningRoundDetailResp latestRound = null;
        if (DatasetSourceTypeEnum.MINING.getType().equalsIgnoreCase(reqVO.getSourceType())) {
            if (!StringUtils.hasText(reqVO.getSourceRefId())) {
                throw ServiceExceptionUtil.exception(DATASET_SOURCE_REF_ID_REQUIRED);
            }
            // 一个挖掘任务仅允许创建一个数据集（锁内二次校验，拦截并发重复创建）
            DatasetDO existsBySource = datasetMapper.selectBySource(
                    DatasetSourceTypeEnum.MINING.getType(), reqVO.getSourceRefId());
            if (existsBySource != null) {
                throw ServiceExceptionUtil.exception(DATASET_MINING_TASK_DATASET_EXISTS, existsBySource.getDatasetNo());
            }
            Long miningTaskId = parseMiningTaskId(reqVO.getSourceRefId());
            MiningPlatformResult<MiningLatestRoundResp> roundResult = miningPlatformFeignClient
                    .getLatestRound(miningTaskId);
            if (roundResult == null || !roundResult.isSuccess() || roundResult.getData() == null) {
                String detail = roundResult == null ? "null"
                        : "code=" + roundResult.getCode() + ",message=" + roundResult.getMessage();
                throw ServiceExceptionUtil.exception(DATASET_MINING_QUERY_FAILED, detail);
            }
            latestRound = roundResult.getData().getLatestRound();
            if (latestRound == null) {
                throw ServiceExceptionUtil.exception(DATASET_MINING_TASK_NOT_DISPATCHED);
            }
            if (!"SUCCESS".equalsIgnoreCase(latestRound.getStatus())) {
                throw ServiceExceptionUtil.exception(DATASET_MINING_ROUND_NOT_SUCCESS, latestRound.getStatus());
            }
        }

        DatasetDO datasetDO = DatasetConvert.INSTANCE.convert(reqVO);
        if (datasetDO.getUsageType() == null) {
            datasetDO.setUsageType(DatasetUsageTypeEnum.GENERAL.getType());
        }
        if (datasetDO.getStatus() == null) {
            datasetDO.setStatus(DatasetStatusEnum.ACTIVE.getStatus());
        }
        if (datasetDO.getVisibility() == null) {
            datasetDO.setVisibility(DatasetVisibilityEnum.TENANT.getVisibility());
        }
        if (StrUtil.isBlank(reqVO.getDatasetType())) {
            datasetDO.setDatasetType(DatasetTypeEnum.CLIP.getType());
        }
        if (autoDatasetNo) {
            datasetDO.setDatasetNo(datasetNoGenerator.generate(datasetDO));
        }
        datasetMapper.insert(datasetDO);

        DatasetVersionCreateReqVO versionReq = new DatasetVersionCreateReqVO();
        versionReq.setDatasetId(datasetDO.getId());
        versionReq.setDescription("初始版本");
        DatasetVersionDO version = datasetVersionService.createVersion(versionReq);
        datasetDO.setLatestVersionId(version.getId());

        if (DatasetSourceTypeEnum.MANUAL.getType().equalsIgnoreCase(reqVO.getSourceType())) {
            List<String> clipNoList = reqVO.getClipNoList();
            if (clipNoList != null && !clipNoList.isEmpty()) {
                datasetItemService.addItemsByClipNos(version.getId(), clipNoList);
            }
        } else if (DatasetSourceTypeEnum.MINING.getType().equalsIgnoreCase(reqVO.getSourceType())) {
            String round = String.valueOf(latestRound.getRoundNo());
            DatasetImportJobDO job = datasetImportService.createJob(
                    datasetDO.getId(),
                    version.getId(),
                    reqVO.getSourceType(),
                    reqVO.getSourceRefId(),
                    round, null,
                    TenantContextHolder.getTenantId(),
                    DatasetImportJobStatusEnum.PENDING,
                    reqVO.getPublish(), reqVO.getPublishUseType());
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    datasetImportService.submitAsync(job.getId());
                }
            });
        }

        return datasetDO;
    }

    @Override
    public DatasetGtItemBatchAddRespVO addGtItemsByTaskType(DatasetGtItemBatchAddReqVO reqVO) {
        String taskType = reqVO.getTaskType().trim();
        // 调用方不传租户：以条目中首个可查到的 clip 所属租户为准，
        // 后续数据集/版本/条目读写均在该租户下执行（tenant_id 由租户拦截器自动填充）
        Long tenantId = resolveTenantIdByClipNo(reqVO.getItems());
        // 用 Runnable 变体：异常原样透传（Callable 变体会把 ServiceException 包成 RuntimeException，丢失错误码）
        AtomicReference<DatasetGtItemBatchAddRespVO> resultRef = new AtomicReference<>();
        TenantUtils.execute(tenantId, () -> resultRef.set(doAddGtItemsByTaskType(taskType, reqVO.getDatasetNo(), reqVO.getItems())));
        return resultRef.get();
    }

    @Override
    public DatasetGtInfoRespVO getGtDatasetByTaskType(String taskType, Long tenantId) {
        String normalizedTaskType = taskType.trim();
        // taskType 的 GT 数据集全局唯一（跨租户），忽略租户查询
        DatasetDO dataset = datasetMapper.selectByUsageTypeAndTaskType(
                DatasetUsageTypeEnum.GT.getType(), normalizedTaskType);
        // 兜底创建：tenantId 为空时使用默认租户
        Long effectiveTenantId = tenantId != null ? tenantId : dataLakeProperties.getDefaultTenantId();
        if (dataset == null) {
            // 在指定（或默认）租户下建 GT 数据集（含初始 BUILDING 版本）
            try {
                dataset = TenantUtils.execute(effectiveTenantId, () -> createGtDataset(normalizedTaskType));
            } catch (ServiceException e) {
                if (!DATASET_GT_TASK_TYPE_EXISTS.getCode().equals(e.getCode())) {
                    throw e;
                }
                // 并发首建竞态：已被其他租户抢先创建，本接口为全局查询，直接复用先创建者
                dataset = datasetMapper.selectByUsageTypeAndTaskType(
                        DatasetUsageTypeEnum.GT.getType(), normalizedTaskType);
                if (dataset == null) {
                    throw e;
                }
            }
        }
        DatasetGtInfoRespVO resp = new DatasetGtInfoRespVO()
                .setDatasetId(dataset.getId())
                .setDatasetNo(dataset.getDatasetNo())
                .setName(dataset.getName())
                .setTaskType(dataset.getTaskType())
                .setStatus(dataset.getStatus());
        if (dataset.getLatestVersionId() != null) {
            DatasetVersionDO version = datasetVersionMapper.selectById(dataset.getLatestVersionId());
            if (version != null) {
                resp.setLatestVersionId(version.getId());
                resp.setLatestVersionNo(version.getVersionNo());
                resp.setLatestVersionStatus(version.getStatus());
                resp.setLatestItemCount(version.getItemCount());
            }
        }
        return resp;
    }

    /**
     * 取首个能查到的 clip 所属租户；全部查不到时无法确定租户，报 clip 不存在
     */
    private Long resolveTenantIdByClipNo(List<DatasetGtItemBatchAddReqVO.GtItem> items) {
        String firstClipNo = "";
        for (DatasetGtItemBatchAddReqVO.GtItem item : items) {
            if (item == null || !StringUtils.hasText(item.getClipNo())) {
                continue;
            }
            if (firstClipNo.isEmpty()) {
                firstClipNo = item.getClipNo().trim();
            }
            ClipDO clip = TenantUtils.executeIgnore(() ->
                            clipMapper.selectListByClipNos(List.of(item.getClipNo().trim())))
                    .stream().findFirst().orElse(null);
            if (clip != null && clip.getTenantId() != null) {
                return clip.getTenantId();
            }
        }
        throw ServiceExceptionUtil.exception(CLIP_NOT_EXISTS, firstClipNo);
    }

    private DatasetGtItemBatchAddRespVO doAddGtItemsByTaskType(String taskType, String datasetNo,
                                                               List<DatasetGtItemBatchAddReqVO.GtItem> items) {
        // 传入 datasetNo 时直接定位数据集，跳过按 taskType 查找/自动创建（taskType 仅用于版本描述等兜底）
        DatasetDO dataset;
        if (StringUtils.hasText(datasetNo)) {
            dataset = datasetMapper.selectByDatasetNo(datasetNo.trim());
            if (dataset == null) {
                throw ServiceExceptionUtil.exception(DATASET_NOT_EXISTS, datasetNo.trim());
            }
            // 仅允许写入 GT 数据集，防止误传挖掘/普通数据集编号
            if (!DatasetUsageTypeEnum.GT.getType().equals(dataset.getUsageType())) {
                throw ServiceExceptionUtil.exception(DATASET_NOT_GT, datasetNo.trim(), dataset.getUsageType());
            }
        } else {
            // GT 数据集在 clip 所属租户内 get-or-create；taskType 的 GT 数据集建在其他租户时，
            // 由创建分支的跨租户唯一性校验给出明确报错
            dataset = datasetMapper.selectByUsageTypeAndTaskType(
                    DatasetUsageTypeEnum.GT.getType(), taskType);
            if (dataset == null) {
                dataset = createGtDataset(taskType);
            }
        }
        return addGtItemsToDataset(dataset, taskType, items);
    }

    /**
     * 自动创建 GT 数据集（CLIP/GT/DERIVED）。并发首建时 createDataset 的跨租户唯一校验可能抛出
     * DATASET_GT_TASK_TYPE_EXISTS，此时重查复用已建数据集，保证 get-or-create 语义
     */
    private DatasetDO createGtDataset(String taskType) {
        DatasetCreateReqVO createReq = new DatasetCreateReqVO();
        createReq.setName("gt_" + taskType);
        createReq.setDescription("GT 真值数据集（任务类型：" + taskType + "），标注回传自动创建");
        createReq.setDatasetType(DatasetTypeEnum.CLIP.getType());
        createReq.setUsageType(DatasetUsageTypeEnum.GT.getType());
        createReq.setSourceType(DatasetSourceTypeEnum.DERIVED.getType());
        createReq.setTaskType(taskType);
        try {
            return createDataset(createReq);
        } catch (ServiceException e) {
            if (!DATASET_GT_TASK_TYPE_EXISTS.getCode().equals(e.getCode())) {
                throw e;
            }
            // 并发首建竞态：重查复用先创建者；本租户查不到说明 GT 数据集建在其他租户，原样抛出
            DatasetDO exists = datasetMapper.selectByUsageTypeAndTaskType(
                    DatasetUsageTypeEnum.GT.getType(), taskType);
            if (exists == null) {
                throw e;
            }
            return exists;
        }
    }

    private DatasetGtItemBatchAddRespVO addGtItemsToDataset(DatasetDO dataset, String taskType,
                                                            List<DatasetGtItemBatchAddReqVO.GtItem> items) {
        // 冻结/归档数据集只读，禁止写入
        if (DatasetStatusEnum.isReadOnly(dataset.getStatus())) {
            throw ServiceExceptionUtil.exception(DATASET_READ_ONLY, "添加 GT 条目");
        }
        DatasetVersionCreateReqVO versionReq = new DatasetVersionCreateReqVO();
        versionReq.setDatasetId(dataset.getId());
        versionReq.setDescription("GT 标注产物写入（任务类型：" + taskType + "）");
        // 已有 BUILDING 版本则复用，否则新建并复制上一版本条目（内部持数据集版本锁）
        DatasetVersionDO version = datasetVersionService.getOrCreateBuildingVersion(versionReq);

        // clipNo 去重（首个 exportPath/deliveryDate 生效），itemNo = clipNo，storage_uri = exportPath
        Map<String, String> storageUriByClipNo = new LinkedHashMap<>();
        Map<String, String> deliveryDateByClipNo = new LinkedHashMap<>();
        Map<String, String> gtUsageByClipNo = new LinkedHashMap<>();
        for (DatasetGtItemBatchAddReqVO.GtItem item : items) {
            if (item == null || !StringUtils.hasText(item.getClipNo())) {
                continue;
            }
            String clipNo = item.getClipNo().trim();
            storageUriByClipNo.putIfAbsent(clipNo,
                    StringUtils.hasText(item.getExportPath()) ? item.getExportPath().trim() : null);
            if (StringUtils.hasText(item.getDeliveryDate())) {
                deliveryDateByClipNo.putIfAbsent(clipNo, item.getDeliveryDate().trim());
            }
            if (StringUtils.hasText(item.getGtUsage())) {
                gtUsageByClipNo.putIfAbsent(clipNo, item.getGtUsage().trim());
            }
        }
        DatasetItemAddResult addResult = datasetItemService.addGtItemsByClipNos(version.getId(),
                new ArrayList<>(storageUriByClipNo.keySet()), storageUriByClipNo, deliveryDateByClipNo);

        // 验收导出回写：导出路径（gtPath）、交付日期（deliveryDate）、GT 用途（gtUsage）合并到 clip.label_status 的 {taskType} 明细
        clipService.updateGtExportInfo(taskType, storageUriByClipNo, deliveryDateByClipNo, gtUsageByClipNo);

        DatasetGtItemBatchAddRespVO resp = new DatasetGtItemBatchAddRespVO();
        resp.setDatasetId(dataset.getId());
        resp.setDatasetNo(dataset.getDatasetNo());
        resp.setVersionId(version.getId());
        resp.setAddedCount(addResult.getAdded());
        return resp;
    }

    @Override
    @TenantIgnore
    public PageResult<DatasetRespVO> getDatasetPage(DatasetPageReqVO reqVO) {
        // 当前登录用户 ID，用于 PRIVATE 可见性判定；不作为强制过滤条件
        Long loginUserId = getLoginUserId();
        reqVO.setCurrentCreator(loginUserId != null ? String.valueOf(loginUserId) : null);
        // 优先取上下文租户；取不到则从登录用户信息兜底
        Long tenantId = TenantContextHolder.getTenantId();
        if (tenantId == null) {
            LoginUser loginUser = getLoginUser();
            if (loginUser != null) {
                tenantId = loginUser.getTenantId();
            }
        }
        reqVO.setTenantId(tenantId);
        PageResult<DatasetDO> pageResult = datasetMapper.selectPage(reqVO);
        List<DatasetRespVO> voList = DatasetConvert.INSTANCE.convertList(pageResult.getList());
        fillVersionInfo(voList);
        return new PageResult<>(
                voList,
                pageResult.getTotal() == null ? 0L : pageResult.getTotal()
        );
    }

    @Override
    public DatasetRespVO getDataset(Long id) {
        DatasetDO dataset = datasetMapper.selectById(id);
        if (dataset == null) {
            throw ServiceExceptionUtil.exception(DATASET_NOT_EXISTS, id);
        }
        DatasetRespVO vo = DatasetConvert.INSTANCE.convert(dataset);
        fillVersionInfo(List.of(vo));
        return vo;
    }

    @Override
    public PageResult<DatasetSimpleRespVO> listByUsageType(DatasetSimplePageReqVO reqVO) {
        PageResult<DatasetDO> page = datasetMapper.selectPageByUsageAndKeyword(reqVO);
        if (page.getList().isEmpty()) {
            return PageResult.empty(page.getTotal());
        }
        // 批量加载已发布版本，按数据集分组
        List<Long> datasetIds = page.getList().stream().map(DatasetDO::getId).collect(Collectors.toList());
        Map<Long, List<DatasetVersionDO>> versionMap = datasetVersionMapper
                .selectReleasedListByDatasetIds(datasetIds).stream()
                .collect(Collectors.groupingBy(DatasetVersionDO::getDatasetId));
        List<DatasetSimpleRespVO> voList = page.getList().stream().map(dataset -> {
            DatasetSimpleRespVO vo = new DatasetSimpleRespVO();
            vo.setId(dataset.getId());
            vo.setName(dataset.getName());
            vo.setDatasetNo(dataset.getDatasetNo());
            vo.setVersions(convertSimpleVersionList(versionMap.getOrDefault(dataset.getId(), List.of())));
            return vo;
        }).collect(Collectors.toList());
        return new PageResult<>(voList, page.getTotal());
    }

    private List<DatasetSimpleVersionRespVO> convertSimpleVersionList(List<DatasetVersionDO> versions) {
        return versions.stream().map(version -> {
            DatasetSimpleVersionRespVO versionVO = new DatasetSimpleVersionRespVO();
            versionVO.setId(version.getId());
            versionVO.setVersionNo(version.getVersionNo());
            versionVO.setItemCount(version.getItemCount());
            versionVO.setUseType(version.getUseType());
            versionVO.setPreheatStatus(version.getPreheatStatus());
            return versionVO;
        }).collect(Collectors.toList());
    }

    @Override
    public List<MiningTaskDatasetRespVO> listBoundByMiningTaskIds(List<Long> miningTaskIds) {
        if (miningTaskIds == null || miningTaskIds.isEmpty()) {
            return List.of();
        }
        List<String> idStrs = miningTaskIds.stream().distinct().map(String::valueOf).collect(Collectors.toList());
        List<DatasetDO> datasets = datasetMapper.selectListByMiningTaskIds(idStrs);
        if (datasets.isEmpty()) {
            return List.of();
        }
        // 批量加载各数据集最新版本 + 全部导入任务
        List<DatasetImportJobDO> jobs = datasetImportJobMapper.selectListByDatasetIds(
                datasets.stream().map(DatasetDO::getId).collect(Collectors.toSet()));
        Map<Long, List<DatasetImportJobDO>> jobsByDataset = jobs.stream()
                .collect(Collectors.groupingBy(DatasetImportJobDO::getDatasetId));
        // 版本号映射：最新版本 + 各导入任务关联的版本
        Set<Long> versionIds = new HashSet<>();
        datasets.stream().map(DatasetDO::getLatestVersionId).filter(java.util.Objects::nonNull).forEach(versionIds::add);
        jobs.stream().map(DatasetImportJobDO::getVersionId).filter(java.util.Objects::nonNull).forEach(versionIds::add);
        Map<Long, DatasetVersionDO> versionMap = new HashMap<>();
        if (!versionIds.isEmpty()) {
            datasetVersionMapper.selectBatchIds(versionIds).forEach(v -> versionMap.put(v.getId(), v));
        }

        List<MiningTaskDatasetRespVO> result = new ArrayList<>(datasets.size());
        for (DatasetDO d : datasets) {
            MiningTaskDatasetRespVO vo = new MiningTaskDatasetRespVO();
            vo.setMiningTaskId(parseLongQuietly(d.getSourceRefId()));
            vo.setDatasetId(d.getId());
            vo.setDatasetNo(d.getDatasetNo());
            vo.setDatasetName(d.getName());
            vo.setDatasetStatus(d.getStatus());
            DatasetVersionDO v = versionMap.get(d.getLatestVersionId());
            if (v != null) {
                vo.setLatestVersionId(v.getId());
                vo.setLatestVersionNo(v.getVersionNo());
                vo.setLatestVersionStatus(v.getStatus());
                vo.setLatestMiningRound(v.getMiningRound());
                vo.setLatestVersionTime(v.getFreezeTime() != null ? v.getFreezeTime() : v.getUpdateTime());
            }
            // 所有导入轮次（mapper 已按 数据集 → 轮次数值 → id 排序）
            List<MiningTaskDatasetRespVO.ImportRoundVO> rounds =
                    jobsByDataset.getOrDefault(d.getId(), List.of()).stream()
                            .map(j -> {
                                MiningTaskDatasetRespVO.ImportRoundVO r = new MiningTaskDatasetRespVO.ImportRoundVO();
                                r.setRound(j.getRound());
                                r.setStatus(j.getStatus());
                                r.setVersionId(j.getVersionId());
                                DatasetVersionDO jv = versionMap.get(j.getVersionId());
                                r.setVersionNo(jv == null ? null : jv.getVersionNo());
                                r.setEndTime(j.getEndTime());
                                return r;
                            })
                            .collect(Collectors.toList());
            vo.setRounds(rounds);
            result.add(vo);
        }
        return result;
    }

    private static Long parseLongQuietly(String s) {
        if (s == null || s.isEmpty()) {
            return null;
        }
        try {
            return Long.parseLong(s);
        } catch (NumberFormatException e) {
            return null;
        }
    }

    @Override
    public List<MiningTaskCandidateRespVO> listUnboundMiningTasks(String keyword) {
        // 已绑定数据集的挖掘任务 ID 集合
        Set<String> boundIds = new HashSet<>(datasetMapper.selectBoundMiningTaskIds());

        List<MiningTaskCandidateRespVO> result = new ArrayList<>();
        int pageNum = 1;
        while (result.size() < MINING_CANDIDATE_LIMIT && pageNum <= MINING_CANDIDATE_MAX_PAGES) {
            MiningPlatformResult<MiningTaskPageResp> r = miningPlatformFeignClient
                    .pageMiningTasks(MINING_TASK_DONE_STATUS, keyword, null, pageNum, MINING_CANDIDATE_PAGE_SIZE);
            if (r == null || !r.isSuccess() || r.getData() == null) {
                String detail = r == null ? "null" : "code=" + r.getCode() + ",message=" + r.getMessage();
                throw ServiceExceptionUtil.exception(DATASET_MINING_QUERY_FAILED, detail);
            }
            List<MiningTaskResp> list = r.getData().getList() == null ? List.of() : r.getData().getList();
            if (list.isEmpty()) {
                break;
            }
            for (MiningTaskResp t : list) {
                if (t.getId() == null || boundIds.contains(String.valueOf(t.getId()))) {
                    continue; // 过滤掉已绑定数据集的挖掘任务
                }
                result.add(toCandidateVO(t));
                if (result.size() >= MINING_CANDIDATE_LIMIT) {
                    break;
                }
            }
            if (list.size() < MINING_CANDIDATE_PAGE_SIZE) {
                break;
            }
            pageNum++;
        }
        return result;
    }

    private static MiningTaskCandidateRespVO toCandidateVO(MiningTaskResp t) {
        MiningTaskCandidateRespVO vo = new MiningTaskCandidateRespVO();
        vo.setId(t.getId());
        vo.setTaskNo(t.getTaskNo());
        vo.setTaskName(t.getTaskName());
        vo.setStatus(t.getStatus());
        vo.setCreator(t.getCreator());
        vo.setTotalHitCount(t.getTotalHitCount());
        vo.setTotalRounds(t.getTotalRounds());
        vo.setLatestIncrementCount(t.getLatestIncrementCount());
        vo.setCreateTime(t.getCreateTime());
        return vo;
    }

    @Override
    public List<DatasetJoinCandidateRespVO> listJoinCandidates(String datasetType) {
        List<DatasetDO> datasets = datasetMapper.selectJoinCandidates(datasetType);
        if (datasets.isEmpty()) {
            return List.of();
        }
        // PRIVATE 数据集仅创建者本人可加入
        Long loginUserId = getLoginUserId();
        String creator = loginUserId != null ? String.valueOf(loginUserId) : null;
        Set<Long> visibleDatasetIds = datasets.stream()
                .filter(d -> !DatasetVisibilityEnum.PRIVATE.getVisibility().equalsIgnoreCase(d.getVisibility())
                        || (creator != null && creator.equals(d.getCreator())))
                .map(DatasetDO::getId)
                .collect(Collectors.toSet());
        if (visibleDatasetIds.isEmpty()) {
            return List.of();
        }
        // 批量加载版本，按数据集分组
        Map<Long, List<DatasetVersionDO>> versionMap = datasetVersionMapper.selectListByDatasetIds(visibleDatasetIds)
                .stream().collect(Collectors.groupingBy(DatasetVersionDO::getDatasetId));

        List<DatasetJoinCandidateRespVO> result = new ArrayList<>();
        for (DatasetDO d : datasets) {
            if (!visibleDatasetIds.contains(d.getId())) {
                continue;
            }
            List<DatasetVersionDO> versions = versionMap.getOrDefault(d.getId(), List.of());
            DatasetVersionDO building = versions.stream()
                    .filter(v -> DatasetVersionStatusEnum.BUILDING.getStatus().equals(v.getStatus()))
                    .findFirst().orElse(null);
            DatasetJoinCandidateRespVO vo = new DatasetJoinCandidateRespVO();
            vo.setId(d.getId());
            vo.setDatasetNo(d.getDatasetNo());
            vo.setName(d.getName());
            vo.setDatasetType(d.getDatasetType());
            vo.setUsageType(d.getUsageType());
            vo.setSourceType(d.getSourceType());
            vo.setTaskType(d.getTaskType());
            vo.setStatus(d.getStatus());
            if (building != null) {
                vo.setBuildingExists(true);
                vo.setTargetVersionNo(building.getVersionNo());
                vo.setItemCount(building.getItemCount());
            } else {
                // 下一版本号必须基于已存在的最大版本号（含 DEPRECATED）：漏掉废弃版本会让新建版本
                // 撞上 (dataset_id, version_no) 唯一索引；条目数直接展示最新版本，不区分版本状态
                DatasetVersionDO latest = versions.stream()
                        .filter(v -> !DatasetVersionStatusEnum.BUILDING.getStatus().equals(v.getStatus()))
                        .max(Comparator.comparingInt(v -> versionNoOrder(v.getVersionNo())))
                        .orElse(null);
                vo.setBuildingExists(false);
                vo.setTargetVersionNo(nextVersionNo(latest == null ? null : latest.getVersionNo()));
                vo.setItemCount(latest == null ? 0 : latest.getItemCount());
            }
            result.add(vo);
        }
        return result;
    }

    /**
     * 版本号排序权重：v1 -> 1，无法解析时回退为 0
     */
    private static int versionNoOrder(String versionNo) {
        if (versionNo == null || versionNo.isEmpty()) {
            return 0;
        }
        String digits = versionNo.toLowerCase().startsWith("v")
                ? versionNo.substring(1) : versionNo;
        try {
            return Integer.parseInt(digits);
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    @Override
    public DatasetStatisticsRespVO getStatistics() {
        DatasetStatisticsRespVO vo = new DatasetStatisticsRespVO();
        Map<String, Long> statusCount = datasetMapper.selectCountGroupByStatus();
        vo.setStatusCountMap(statusCount);
        vo.setTotalCount(statusCount.values().stream().mapToLong(Long::longValue).sum());
        vo.setReleasedVersionCount(datasetVersionMapper.countByStatus(
                DatasetVersionStatusEnum.RELEASED.getStatus()));

        // GT 统计：每个 GT 池数据集取最新版本（latestVersionId）的条目数求和；标注项目按 taskType 去重计数
        List<DatasetDO> gtDatasets = datasetMapper.selectListByUsageType(
                DatasetUsageTypeEnum.GT.getType());
        long gtClipCount = 0L;
        Set<String> gtProjects = new HashSet<>();
        if (!gtDatasets.isEmpty()) {
            Set<Long> latestVersionIds = gtDatasets.stream()
                    .map(DatasetDO::getLatestVersionId)
                    .filter(java.util.Objects::nonNull)
                    .collect(Collectors.toSet());
            if (!latestVersionIds.isEmpty()) {
                gtClipCount = datasetVersionMapper.selectBatchIds(latestVersionIds).stream()
                        .map(DatasetVersionDO::getItemCount)
                        .filter(java.util.Objects::nonNull)
                        .mapToLong(Integer::longValue)
                        .sum();
            }
            for (DatasetDO d : gtDatasets) {
                if (StringUtils.hasText(d.getTaskType())) {
                    gtProjects.add(d.getTaskType());
                }
            }
        }
        vo.setGtClipCount(gtClipCount);
        vo.setGtProjectCount(gtProjects.size());
        return vo;
    }

    /**
     * 根据最大版本号生成下一个版本号：v1, v2, ...
     */
    private static String nextVersionNo(String maxVersionNo) {
        if (maxVersionNo == null || maxVersionNo.isEmpty()) {
            return "v1";
        }
        String digits = maxVersionNo.toLowerCase().startsWith("v")
                ? maxVersionNo.substring(1) : maxVersionNo;
        try {
            return "v" + (Integer.parseInt(digits) + 1);
        } catch (NumberFormatException e) {
            return "v1";
        }
    }

    /**
     * 批量填充最新版本信息（latestVersionNo/Status/ItemCount/Time）和 creatorName
     */
    private void fillVersionInfo(List<DatasetRespVO> voList) {
        if (voList == null || voList.isEmpty()) {
            return;
        }
        // 收集所有 latestVersionId
        Set<Long> versionIds = voList.stream()
                .map(DatasetRespVO::getLatestVersionId)
                .filter(java.util.Objects::nonNull)
                .collect(Collectors.toSet());
        Map<Long, DatasetVersionDO> versionMap = new HashMap<>();
        if (!versionIds.isEmpty()) {
            datasetVersionMapper.selectBatchIds(versionIds)
                    .forEach(v -> versionMap.put(v.getId(), v));
        }
        // 批量查询创建人昵称（creator 存的是用户 ID）
        Map<Long, String> userNicknameMap = loadCreatorNicknames(voList);
        for (DatasetRespVO vo : voList) {
            DatasetVersionDO version = versionMap.get(vo.getLatestVersionId());
            if (version != null) {
                vo.setLatestVersionNo(version.getVersionNo());
                vo.setLatestVersionStatus(version.getStatus());
                vo.setPreheatStatus(version.getPreheatStatus());
                vo.setLatestVersionUseType(version.getUseType());
                vo.setLatestItemCount(version.getItemCount());
                // RELEASED 取冻结时间，否则取更新时间
                vo.setLatestVersionTime(version.getFreezeTime() != null
                        ? version.getFreezeTime() : version.getUpdateTime());
            }
            vo.setCreatorName(parseUserId(vo.getCreator())
                    .map(userNicknameMap::get).orElse(null));
        }
    }

    /**
     * 批量加载创建人 ID -> 昵称映射；RPC 失败时返回空 Map（不影响主流程，creatorName 为 null）
     */
    private Map<Long, String> loadCreatorNicknames(List<DatasetRespVO> voList) {
        Set<Long> userIds = voList.stream()
                .map(DatasetRespVO::getCreator)
                .map(this::parseUserId)
                .filter(Optional::isPresent)
                .map(Optional::get)
                .collect(Collectors.toSet());
        if (userIds.isEmpty()) {
            return new HashMap<>();
        }
        try {
            CommonResult<List<PortalUserResp>> result = portalUserFeignClient.getUserList(userIds);
            if (result == null || !result.isSuccess() || result.getData() == null) {
                log.warn("[loadCreatorNicknames][查询用户昵称失败 result={}]", result);
                return new HashMap<>();
            }
            return result.getData().stream()
                    .filter(u -> u.getId() != null)
                    .collect(Collectors.toMap(PortalUserResp::getId,
                            u -> u.getNickname() == null ? "" : u.getNickname(), (a, b) -> a));
        } catch (Exception e) {
            log.warn("[loadCreatorNicknames][查询用户昵称异常 userIds={}]", userIds, e);
            return new HashMap<>();
        }
    }

    private Optional<Long> parseUserId(String creator) {
        if (!StringUtils.hasText(creator)) {
            return Optional.empty();
        }
        try {
            return Optional.of(Long.valueOf(creator.trim()));
        } catch (NumberFormatException e) {
            return Optional.empty();
        }
    }

    @Override
    public void freezeDataset(Long id) {
        DatasetDO exists = datasetMapper.selectById(id);
        if (exists == null) {
            throw ServiceExceptionUtil.exception(DATASET_NOT_EXISTS, id);
        }
        // 持数据集版本锁（与新建版本/挖掘同步/移除条目同一把）：锁内保证冻结与入队互斥
        RLock lock = redissonClient.getLock(RedisKeyConstants.LOCK_DATASET_VERSION_PREFIX + id);
        boolean locked;
        try {
            locked = lock.tryLock(LOCK_WAIT_SECONDS, LOCK_LEASE_SECONDS, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw ServiceExceptionUtil.exception(DATASET_LOCK_INTERRUPTED);
        }
        if (!locked) {
            throw ServiceExceptionUtil.exception(DATASET_LOCK_FAILED);
        }
        try {
            DatasetDO lockedDataset = datasetMapper.selectById(id);
            if (lockedDataset == null) {
                throw ServiceExceptionUtil.exception(DATASET_NOT_EXISTS, id);
            }
            String status = lockedDataset.getStatus();
            if (DatasetStatusEnum.LOCKED.getStatus().equalsIgnoreCase(status)) {
                return; // 幂等：已冻结直接返回
            }
            if (DatasetStatusEnum.ARCHIVED.getStatus().equalsIgnoreCase(status)) {
                throw ServiceExceptionUtil.exception(DATASET_FREEZE_STATUS_INVALID, status);
            }
            if (!DatasetStatusEnum.ACTIVE.getStatus().equalsIgnoreCase(status)) {
                throw ServiceExceptionUtil.exception(DATASET_FREEZE_STATUS_INVALID, status);
            }
            // 存在草稿版本时禁止冻结（业务规则）：冻结数据集不允许携带草稿版本；
            // 检查在 dataset 锁内，getOrCreateBuildingVersion 同锁串行，检查后不可能新增 BUILDING
            if (datasetVersionMapper.selectBuildingByDatasetId(id) != null) {
                throw ServiceExceptionUtil.exception(DATASET_FREEZE_HAS_BUILDING);
            }
            // 有进行中的挖掘导入任务时禁止冻结：否则任务会继续写入只读数据集
            if (datasetImportJobMapper.selectActiveByDatasetId(id) != null) {
                throw ServiceExceptionUtil.exception(DATASET_FREEZE_HAS_ACTIVE_IMPORT);
            }
            DatasetDO update = new DatasetDO();
            update.setId(id);
            update.setStatus(DatasetStatusEnum.LOCKED.getStatus());
            datasetMapper.updateById(update);
            log.info("[freezeDataset][id={}]", id);
        } finally {
            if (lock.isHeldByCurrentThread()) {
                lock.unlock();
            }
        }
    }

    @Override
    public void archiveDataset(Long id) {
        DatasetDO exists = datasetMapper.selectById(id);
        if (exists == null) {
            throw ServiceExceptionUtil.exception(DATASET_NOT_EXISTS, id);
        }
        // 持数据集版本锁（与新建版本/挖掘同步/移除条目同一把）：锁内保证归档与入队互斥
        RLock lock = redissonClient.getLock(RedisKeyConstants.LOCK_DATASET_VERSION_PREFIX + id);
        boolean locked;
        try {
            locked = lock.tryLock(LOCK_WAIT_SECONDS, LOCK_LEASE_SECONDS, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw ServiceExceptionUtil.exception(DATASET_LOCK_INTERRUPTED);
        }
        if (!locked) {
            throw ServiceExceptionUtil.exception(DATASET_LOCK_FAILED);
        }
        try {
            DatasetDO lockedDataset = datasetMapper.selectById(id);
            if (lockedDataset == null) {
                throw ServiceExceptionUtil.exception(DATASET_NOT_EXISTS, id);
            }
            String status = lockedDataset.getStatus();
            if (DatasetStatusEnum.ARCHIVED.getStatus().equalsIgnoreCase(status)) {
                return; // 幂等：已归档直接返回
            }
            // 仅冻结状态允许归档
            if (!DatasetStatusEnum.LOCKED.getStatus().equalsIgnoreCase(status)) {
                throw ServiceExceptionUtil.exception(DATASET_ARCHIVE_REQUIRES_LOCKED);
            }
            // 有进行中的挖掘导入任务时禁止归档：否则任务会继续写入已归档数据集
            if (datasetImportJobMapper.selectActiveByDatasetId(id) != null) {
                throw ServiceExceptionUtil.exception(DATASET_ARCHIVE_HAS_ACTIVE_IMPORT);
            }
            DatasetDO update = new DatasetDO();
            update.setId(id);
            update.setStatus(DatasetStatusEnum.ARCHIVED.getStatus());
            datasetMapper.updateById(update);
            log.info("[archiveDataset][id={}]", id);
        } finally {
            if (lock.isHeldByCurrentThread()) {
                lock.unlock();
            }
        }
    }

    @Override
    public void deleteDataset(Long datasetId) {
        DatasetDO exists = datasetMapper.selectById(datasetId);
        if (exists == null) {
            throw ServiceExceptionUtil.exception(DATASET_NOT_EXISTS, datasetId);
        }
        // 仅送标数据集支持删除
        if (!DatasetUsageTypeEnum.ANNOTATION.getType().equalsIgnoreCase(exists.getUsageType())) {
            throw ServiceExceptionUtil.exception(DATASET_DELETE_ONLY_ANNOTATION, exists.getUsageType());
        }
        // 持数据集版本锁（与新建版本/发布/废弃/移除条目同一把）：删除期间不允许任何版本与条目操作
        RLock lock = redissonClient.getLock(RedisKeyConstants.LOCK_DATASET_VERSION_PREFIX + datasetId);
        boolean locked;
        try {
            locked = lock.tryLock(LOCK_WAIT_SECONDS, LOCK_LEASE_SECONDS, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw ServiceExceptionUtil.exception(DATASET_LOCK_INTERRUPTED);
        }
        if (!locked) {
            throw ServiceExceptionUtil.exception(DATASET_LOCK_FAILED);
        }
        try {
            // 等锁期间状态可能变化，锁内复查；已逻辑删除的数据集 selectById 查不到（MP 自动过滤 deleted=0），天然幂等
            DatasetDO lockedDataset = datasetMapper.selectById(datasetId);
            if (lockedDataset == null) {
                throw ServiceExceptionUtil.exception(DATASET_NOT_EXISTS, datasetId);
            }
            if (!DatasetUsageTypeEnum.ANNOTATION.getType().equalsIgnoreCase(lockedDataset.getUsageType())) {
                throw ServiceExceptionUtil.exception(DATASET_DELETE_ONLY_ANNOTATION, lockedDataset.getUsageType());
            }
            // 先改 BOS：已发布版本的 manifest.json 状态置为 DEPRECATED（BUILDING 版本无 manifest 不处理；
            // 存量版本 manifest 缺失时 writer 内部跳过）。BOS 失败则删除整体失败，DB 未动可重试；
            // DB 删除成功后重试时 manifest 重复写 DEPRECATED 幂等自愈（与版本废弃同一失败语义）
            List<DatasetVersionDO> versions = datasetVersionMapper.selectListByDatasetId(datasetId);
            for (DatasetVersionDO version : versions) {
                if (!DatasetVersionStatusEnum.RELEASED.getStatus().equalsIgnoreCase(version.getStatus())) {
                    continue;
                }
                version.setStatus(DatasetVersionStatusEnum.DEPRECATED.getStatus());
                datasetAssetWriter.updateManifestStatus(lockedDataset, version);
            }
            // 再单事务逻辑删三张表（MP 逻辑删除：UPDATE ... SET deleted=1）
            self.deleteDatasetInTransaction(datasetId);
            log.info("[deleteDataset][datasetId={}]", datasetId);
        } finally {
            if (lock.isHeldByCurrentThread()) {
                lock.unlock();
            }
        }
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void deleteDatasetInTransaction(Long datasetId) {
        // 数据集与版本逻辑删除（MP @TableLogic：UPDATE ... SET deleted=1）；条目随版本失效，不单独删除
        datasetMapper.deleteById(datasetId);
        datasetVersionMapper.delete(new LambdaQueryWrapper<DatasetVersionDO>()
                .eq(DatasetVersionDO::getDatasetId, datasetId));
        // 在线导入任务（PENDING/QUEUED/RUNNING）一并逻辑删除：调度定时任务不再拉起已删数据集的任务，
        // RUNNING 任务进行中的分页 CAS 带 deleted=0 条件影响 0 行，worker 抛 ImportJobOwnershipLostException 优雅退出
        int removedJobs = datasetImportJobMapper.deleteActiveByDatasetId(datasetId);
        if (removedJobs > 0) {
            log.info("[deleteDatasetInTransaction][datasetId={}, removedImportJobs={}]", datasetId, removedJobs);
        }
    }

    @Override
    public TagOverviewResultResp.TagOverviewData getTagOverview(Long datasetId, Long versionId, TagStatSortEnum sort) {
        DatasetDO dataset = datasetMapper.selectById(datasetId);
        if (dataset == null) {
            throw ServiceExceptionUtil.exception(DATASET_NOT_EXISTS, datasetId);
        }
        Long targetVersionId = versionId != null ? versionId : dataset.getLatestVersionId();
        if (targetVersionId == null) {
            return null; // 数据集尚无版本，无统计可看
        }
        // 分页参数不暴露给前端：按页循环拉取，累计行数达到 totalNum 才整体返回
        List<TagOverviewItemResp> allRows = new ArrayList<>();
        Long totalNum = null;
        int pageNum = 1;
        while (pageNum <= TAG_DIST_MAX_PAGES) {
            TagOverviewResultResp result = tagDistFeignClient.getTagOverview(
                    datasetId, targetVersionId, pageNum, TAG_OVERVIEW_PAGE_SIZE);
            if (result == null) {
                throw ServiceExceptionUtil.exception(DATASET_TAG_STAT_CALL_FAILED, "外部接口无返回");
            }
            if (result.getErrCode() != null && result.getErrCode() != 0) {
                throw ServiceExceptionUtil.exception(DATASET_TAG_STAT_CALL_FAILED, result.getErrMsg());
            }
            TagOverviewResultResp.TagOverviewData data = result.getData();
            if (data == null) {
                break;
            }
            if (totalNum == null) {
                totalNum = data.getTotalNum();
            }
            List<TagOverviewItemResp> rows = data.getRows();
            if (rows == null || rows.isEmpty()) {
                break;
            }
            allRows.addAll(rows);
            // 已取满 totalNum，或本页不足一页（最后一页）时结束
            if ((totalNum != null && allRows.size() >= totalNum) || rows.size() < TAG_OVERVIEW_PAGE_SIZE) {
                break;
            }
            pageNum++;
        }
        sortTagOverviewRows(allRows, sort);
        return new TagOverviewResultResp.TagOverviewData()
                .setTotalNum(totalNum)
                .setPageSize(TAG_OVERVIEW_PAGE_SIZE)
                .setPageNum(pageNum)
                .setRows(allRows);
    }

    @Override
    public List<TagKeyDetailRespVO> getTagKeyDetails(Long datasetId, Long versionId, String l2Code, String l3Code, TagStatSortEnum sort) {
        DatasetDO dataset = datasetMapper.selectById(datasetId);
        if (dataset == null) {
            throw ServiceExceptionUtil.exception(DATASET_NOT_EXISTS, datasetId);
        }
        Long targetVersionId = versionId != null ? versionId : dataset.getLatestVersionId();
        if (targetVersionId == null) {
            return List.of();
        }
        // 1. 标签 KEY 统计全量（tag_code=ALL，按 totalNum 翻页）
        List<TagKeyItemResp> keys = fetchAllTagKeys(datasetId, targetVersionId, l2Code, l3Code);
        if (keys.isEmpty()) {
            return List.of();
        }
        // 2. 按指定方式排序 KEY（明细按 KEY 编码挂载，顺序随 KEY）
        sortTagKeys(keys, sort);
        // 3. 标签分布明细全量（tag_code=ALL、only_hit=0，含未命中的 KEY）
        List<TagDetailItemResp> details = fetchAllTagDetails(datasetId, targetVersionId, l2Code, l3Code);
        // 4. 明细按标签 KEY 编码分组，挂到对应 KEY 下返回
        Map<String, List<TagDetailItemResp>> detailsByKey = details.stream()
                .filter(row -> row.getScenarioKeyCode() != null)
                .collect(Collectors.groupingBy(TagDetailItemResp::getScenarioKeyCode));
        List<TagKeyDetailRespVO> respList = TagDistConvert.INSTANCE.convertKeyDetailList(keys);
        respList.forEach(resp ->
                resp.setDetails(detailsByKey.getOrDefault(resp.getScenarioKeyCode(), List.of())));
        return respList;
    }

    /**
     * 标签总览行排序：DEFAULT 保持外部目录顺序；CLIP_CNT/MISSING_CNT 按命中次数/缺口值降序（空值置尾）；
     * 汇总行（stat_level=TOTAL）不参与排序，与外部接口默认顺序一致固定置首
     */
    private void sortTagOverviewRows(List<TagOverviewItemResp> rows, TagStatSortEnum sort) {
        if (sort == TagStatSortEnum.DEFAULT) {
            return;
        }
        List<TagOverviewItemResp> totals = rows.stream()
                .filter(row -> TAG_STAT_LEVEL_TOTAL.equals(row.getStatLevel()))
                .toList();
        rows.removeIf(row -> TAG_STAT_LEVEL_TOTAL.equals(row.getStatLevel()));
        if (sort == TagStatSortEnum.CLIP_CNT) {
            rows.sort(Comparator.comparing(TagOverviewItemResp::getClipCnt,
                    Comparator.nullsLast(Comparator.reverseOrder())));
        } else {
            rows.sort(Comparator.comparing(TagOverviewItemResp::getMissingCnt,
                    Comparator.nullsLast(Comparator.reverseOrder())));
        }
        rows.addAll(0, totals);
    }

    /**
     * 标签 KEY 排序：DEFAULT 保持外部目录顺序；CLIP_CNT/MISSING_CNT 按命中次数/缺口值降序（空值置尾）
     */
    private void sortTagKeys(List<TagKeyItemResp> keys, TagStatSortEnum sort) {
        if (sort == TagStatSortEnum.DEFAULT) {
            return;
        }
        if (sort == TagStatSortEnum.CLIP_CNT) {
            keys.sort(Comparator.comparing(TagKeyItemResp::getClipCnt,
                    Comparator.nullsLast(Comparator.reverseOrder())));
        } else {
            keys.sort(Comparator.comparing(TagKeyItemResp::getMissingCnt,
                    Comparator.nullsLast(Comparator.reverseOrder())));
        }
    }

    /**
     * 分页拉取标签 KEY 统计全量数据：累计行数达到 totalNum 或遇最后一页即止，任一页失败直接抛错
     */
    private List<TagKeyItemResp> fetchAllTagKeys(Long datasetId, Long versionId, String l2Code, String l3Code) {
        List<TagKeyItemResp> all = new ArrayList<>();
        Long totalNum = null;
        for (int pageNum = 1; pageNum <= TAG_DIST_MAX_PAGES; pageNum++) {
            TagPageData<TagKeyItemResp> page = requestTagKeysPage(datasetId, versionId, l2Code, l3Code, pageNum);
            if (page == null) {
                break;
            }
            if (totalNum == null) {
                totalNum = page.getTotalNum();
            }
            if (page.getRows() == null || page.getRows().isEmpty()) {
                break;
            }
            all.addAll(page.getRows());
            if ((totalNum != null && all.size() >= totalNum) || page.getRows().size() < TAG_KEYS_PAGE_SIZE) {
                break;
            }
        }
        return all;
    }

    /**
     * 请求一页标签 KEY 统计；外部接口失败（无返回 / errCode != 0）直接抛错
     */
    private TagPageData<TagKeyItemResp> requestTagKeysPage(Long datasetId, Long versionId,
                                                           String l2Code, String l3Code, int pageNum) {
        TagPageResultResp<TagPageData<TagKeyItemResp>> result = tagDistFeignClient.getTagKeys(
                datasetId, versionId, TAG_CODE_ALL, pageNum, TAG_KEYS_PAGE_SIZE, l3Code, l2Code);
        if (result == null) {
            throw ServiceExceptionUtil.exception(DATASET_TAG_STAT_CALL_FAILED, "标签KEY统计接口无返回");
        }
        if (result.getErrCode() != null && result.getErrCode() != 0) {
            throw ServiceExceptionUtil.exception(DATASET_TAG_STAT_CALL_FAILED,
                    "标签KEY统计接口:" + result.getErrMsg());
        }
        return result.getData();
    }

    /**
     * 分页拉取标签分布明细全量数据（NUMBER 分桶 / ENUM 枚举值）：累计行数达到 totalNum
     * 或遇最后一页即止，任一页失败直接抛错
     */
    private List<TagDetailItemResp> fetchAllTagDetails(Long datasetId, Long versionId, String l2Code, String l3Code) {
        List<TagDetailItemResp> all = new ArrayList<>();
        Long totalNum = null;
        for (int pageNum = 1; pageNum <= TAG_DIST_MAX_PAGES; pageNum++) {
            TagPageData<TagDetailItemResp> page = requestTagDetailPage(datasetId, versionId, l2Code, l3Code, pageNum);
            if (page == null) {
                break;
            }
            if (totalNum == null) {
                totalNum = page.getTotalNum();
            }
            if (page.getRows() == null || page.getRows().isEmpty()) {
                break;
            }
            all.addAll(page.getRows());
            if ((totalNum != null && all.size() >= totalNum) || page.getRows().size() < TAG_DETAIL_PAGE_SIZE) {
                break;
            }
        }
        return all;
    }

    /**
     * 请求一页标签分布明细；外部接口失败（无返回 / errCode != 0）直接抛错
     */
    private TagPageData<TagDetailItemResp> requestTagDetailPage(Long datasetId, Long versionId,
                                                                String l2Code, String l3Code, int pageNum) {
        TagPageResultResp<TagPageData<TagDetailItemResp>> result = tagDistFeignClient.getTagDetail(
                datasetId, versionId, TAG_CODE_ALL, 0, pageNum, TAG_DETAIL_PAGE_SIZE, l3Code, l2Code);
        if (result == null) {
            throw ServiceExceptionUtil.exception(DATASET_TAG_STAT_CALL_FAILED, "标签明细接口无返回");
        }
        if (result.getErrCode() != null && result.getErrCode() != 0) {
            throw ServiceExceptionUtil.exception(DATASET_TAG_STAT_CALL_FAILED,
                    "标签明细接口:" + result.getErrMsg());
        }
        return result.getData();
    }

    @Override
    public DatasetItemClipCursorRespVO getDatasetClips(String datasetNo, String versionNo, Long cursor, Integer limit,
                                                       List<Long> clipIdList) {
        return getDatasetClips(datasetNo, versionNo, cursor, limit, clipIdList, false);
    }

    @Override
    public DatasetItemClipCursorRespVO getDatasetClips(String datasetNo, String versionNo, Long cursor, Integer limit,
                                                       List<Long> clipIdList, Boolean addedOnly) {
        DatasetDO dataset = datasetMapper.selectByDatasetNo(datasetNo);
        if (dataset == null) {
            throw ServiceExceptionUtil.exception(DATASET_NOT_EXISTS, datasetNo);
        }
        DatasetVersionDO version = datasetVersionMapper.selectByDatasetIdAndVersionNo(dataset.getId(), versionNo);
        if (version == null) {
            throw ServiceExceptionUtil.exception(VERSION_NO_NOT_EXISTS, datasetNo, versionNo);
        }
        // addedOnly=true 时查上一版本（版本号更小的最近非 BUILDING 版本），用其发布时间作为新增判定基准：
        // 复制继承的条目沿用源条目的 create_time（早于上一版本发布时间），只有发布后新加入的条目 create_time 更晚；
        // 无上一版本（v1）、版本号无法解析或上一版本无发布时间时不做过滤，即当前版本全量条目都算新增
        DatasetVersionDO baselineVersion = null;
        if (Boolean.TRUE.equals(addedOnly)) {
            Integer versionNum = parseVersionNumber(versionNo);
            if (versionNum != null) {
                DatasetVersionDO prevVersion = datasetVersionMapper.selectPrevVersionByVersionNum(dataset.getId(), versionNum);
                if (prevVersion != null && prevVersion.getReleaseTime() != null) {
                    baselineVersion = prevVersion;
                }
            }
        }
        int batchSize = limit == null || limit <= 0 ? DATASET_CLIP_CURSOR_DEFAULT_LIMIT
                : Math.min(limit, DATASET_CLIP_CURSOR_MAX_LIMIT);
        // 多取一条判断是否还有下一页，避免额外 count 查询
        List<DatasetItemDO> items = datasetItemMapper.selectClipListByVersionId(version.getId(), cursor,
                batchSize + 1, clipIdList, baselineVersion == null ? null : baselineVersion.getReleaseTime());
        boolean hasMore = items.size() > batchSize;
        if (hasMore) {
            items = items.subList(0, batchSize);
        }
        DatasetItemClipCursorRespVO resp = new DatasetItemClipCursorRespVO();
        List<Long> clipIds = items.stream()
                .map(DatasetItemDO::getItemRefId)
                .filter(id -> id != null)
                .toList();
        List<ClipDO> clips = clipIds.isEmpty() ? List.of() : clipMapper.selectByIds(clipIds);
        Map<Long, String> bosUrlByClipId = clips.stream()
                .filter(clip -> StrUtil.isNotBlank(clip.getClipPath()))
                .collect(Collectors.toMap(ClipDO::getId, ClipDO::getClipPath, (a, b) -> a));
        // PingCode 编号/ID：仅 PINGCODE 来源透出编号（source_ref_id），ID 为冗余的 ping_code_id
        Map<Long, String> pingcodeByClipId = clips.stream()
                .filter(clip -> ClipSourceTypeEnum.PINGCODE.getType().equals(clip.getSourceType())
                        && StrUtil.isNotBlank(clip.getSourceRefId()))
                .collect(Collectors.toMap(ClipDO::getId, ClipDO::getSourceRefId, (a, b) -> a));
        Map<Long, String> pingCodeIdByClipId = clips.stream()
                .filter(clip -> StrUtil.isNotBlank(clip.getPingCodeId()))
                .collect(Collectors.toMap(ClipDO::getId, ClipDO::getPingCodeId, (a, b) -> a));
        // gtPath 从 GT 产物（dm_artifact：type=gt、name=taskType、uri=gtPath）组装，不再解析 label_status
        Map<Long, Map<String, String>> gtPathByClipId = new HashMap<>();
        for (ArtifactDO artifact : artifactMapper.selectAvailableByClipIdsAndType(clipIds, "gt")) {
            if (artifact.getClipId() == null || StrUtil.isBlank(artifact.getArtifactName())
                    || StrUtil.isBlank(artifact.getStorageUri())) {
                continue;
            }
            gtPathByClipId.computeIfAbsent(artifact.getClipId(), k -> new HashMap<>())
                    .put(artifact.getArtifactName(), artifact.getStorageUri());
        }
        resp.setList(items.stream()
                .map(item -> new DatasetItemSimpleRespVO()
                        .setItemId(item.getId())
                        .setClipId(item.getItemRefId())
                        .setItemNo(item.getItemNo())
                        .setBosUrl(bosUrlByClipId.get(item.getItemRefId()))
                        .setPingCode(pingcodeByClipId.get(item.getItemRefId()))
                        .setPingCodeId(pingCodeIdByClipId.get(item.getItemRefId()))
                        .setLabelStatus(gtPathByClipId.get(item.getItemRefId())))
                .toList());
        resp.setNextCursor(hasMore ? items.get(items.size() - 1).getId() : null);
        if (baselineVersion != null) {
            resp.setBaselineVersionId(baselineVersion.getId());
            resp.setBaselineVersionNo(baselineVersion.getVersionNo());
            resp.setBaselineReleaseTime(baselineVersion.getReleaseTime());
        }
        return resp;
    }

    /**
     * 解析版本号数值（v3 / V3 / 3 -> 3），无法解析返回 null
     */
    private static Integer parseVersionNumber(String versionNo) {
        if (StrUtil.isBlank(versionNo)) {
            return null;
        }
        String digits = versionNo.trim();
        if (digits.toLowerCase().startsWith("v")) {
            digits = digits.substring(1);
        }
        try {
            return Integer.parseInt(digits);
        } catch (NumberFormatException e) {
            return null;
        }
    }

    /**
     * 解析 clip.label_status，仅提取各任务类型的 gtPath（不返回 status 等其他字段）
     */
    private static Map<String, String> parseLabelGtPaths(String labelStatus) {
        if (StrUtil.isBlank(labelStatus)) {
            return Map.of();
        }
        try {
            JSONObject json = JSON.parseObject(labelStatus);
            if (json == null) {
                return Map.of();
            }
            Map<String, String> result = new HashMap<>();
            for (String taskType : json.keySet()) {
                JSONObject detail = json.getJSONObject(taskType);
                String gtPath = detail == null ? null : detail.getString("gtPath");
                if (StrUtil.isNotBlank(gtPath)) {
                    result.put(taskType, gtPath);
                }
            }
            return result;
        } catch (Exception e) {
            log.warn("[parseLabelGtPaths][label_status 解析失败: {}]", labelStatus, e);
            return Map.of();
        }
    }

    @Override
    public DatasetDetailStatisticsRespVO getDetailStatistics(Long datasetId) {
        DatasetDO dataset = datasetMapper.selectById(datasetId);
        if (dataset == null) {
            throw ServiceExceptionUtil.exception(DATASET_NOT_EXISTS, datasetId);
        }
        DatasetDetailStatisticsRespVO resp = new DatasetDetailStatisticsRespVO();
        resp.setDatasetId(datasetId);
        resp.setLatestVersionId(dataset.getLatestVersionId());
        if (dataset.getLatestVersionId() == null) {
            resp.setClipCount(0L);
            resp.setFrameCount(0L);
            resp.setDurationSec(0L);
            return resp;
        }
        Long versionId = dataset.getLatestVersionId();

        // clipCount 单次 COUNT 直接实时查；仅 frameCount 聚合重，走快照/Redis/DB 聚合三级
        long clipCount = datasetItemMapper.countByVersionId(versionId);
        Long frameCount;

        // 1. 发布快照：发布时预计算存入版本表（version.statistics.frame_count，随 casFreeze 原子落库），发布后条目冻结，快照即终值
        frameCount = readPrecomputedFrameCount(versionId);
        String cacheKey = RedisKeyConstants.DATASET_DETAIL_STATISTICS_PREFIX + versionId;
        // 2. Redis 缓存：草稿无快照，缓存聚合值，条目加入/移除时删除强制重算
        if (frameCount == null) {
            try {
                String cached = stringRedisTemplate.opsForValue().get(cacheKey);
                if (cached != null) {
                    frameCount = Long.valueOf(cached);
                }
            } catch (Exception e) {
                log.warn("[getDetailStatistics][读缓存失败,降级查库, versionId:{}]", versionId, e);
            }
        }
        // 3. DB 聚合兜底（含存量版本无快照场景），回写 Redis
        if (frameCount == null) {
            frameCount = artifactMapper.sumFrameCountByVersionId(versionId);
            try {
                stringRedisTemplate.opsForValue().set(cacheKey, String.valueOf(frameCount), DETAIL_STATISTICS_CACHE_TTL);
            } catch (Exception e) {
                log.warn("[getDetailStatistics][写缓存失败, versionId:{}]", versionId, e);
            }
        }

        resp.setClipCount(clipCount);
        resp.setFrameCount(frameCount);
        resp.setDurationSec(clipCount * CLIP_DURATION_SECONDS);
        return resp;
    }

    /**
     * 读版本 statistics JSONB 中的发布快照 frame_count；版本不存在或无快照（存量版本）返回 null
     */
    private Long readPrecomputedFrameCount(Long versionId) {
        DatasetVersionDO version = datasetVersionMapper.selectById(versionId);
        if (version == null || !StringUtils.hasText(version.getStatistics())) {
            return null;
        }
        try {
            JSONObject statistics = JSON.parseObject(version.getStatistics());
            return statistics == null ? null : statistics.getLong("frame_count");
        } catch (Exception e) {
            log.warn("[getDetailStatistics][解析版本统计快照失败, versionId:{}]", versionId, e);
            return null;
        }
    }

    @Override
    public DatasetPreviewOverviewRespVO previewOverview(DatasetPreviewOverviewReqVO reqVO) {
        boolean mining = DatasetSourceTypeEnum.MINING.getType().equalsIgnoreCase(reqVO.getSourceType());

        List<String> allClipNos;
        if (mining) {
            Long miningTaskId = requireMiningTaskId(reqVO.getSourceRefId());
            MiningRoundDetailResp latestRound = requireLatestSuccessRound(miningTaskId);
            allClipNos = fetchAllMiningClipNos(miningTaskId, latestRound.getRoundNo());
        } else {
            allClipNos = normalizeManualClipNos(reqVO.getClipNoList());
        }

        // 全量校验（分批查 clip），统计全局通过/失败数
        boolean annotation = DatasetUsageTypeEnum.ANNOTATION.getType().equalsIgnoreCase(reqVO.getUsageType());
        long pass = 0;
        long failed = 0;
        for (int i = 0; i < allClipNos.size(); i += PREVIEW_BATCH_SIZE) {
            List<String> batch = allClipNos.subList(i, Math.min(i + PREVIEW_BATCH_SIZE, allClipNos.size()));
            Map<String, ClipDO> clipByNo = mapClipByNo(clipMapper.selectListByClipNos(batch));
            Set<Long> pingcodeOverlappedClipIds = annotation
                    ? findPingcodeOverlappedClipIds(clipByNo.values()) : Collections.emptySet();
            for (String clipNo : batch) {
                if (buildPreviewRow(clipNo, clipByNo.get(clipNo), pingcodeOverlappedClipIds).getValid()) {
                    pass++;
                } else {
                    failed++;
                }
            }
        }

        DatasetPreviewOverviewRespVO resp = new DatasetPreviewOverviewRespVO();
        resp.setSourceType(reqVO.getSourceType());
        resp.setTotal((long) allClipNos.size());
        resp.setPassCount(pass);
        resp.setFailedCount(failed);
        return resp;
    }

    @Override
    public DatasetPreviewPageRespVO previewPage(DatasetPreviewPageReqVO reqVO) {
        boolean mining = DatasetSourceTypeEnum.MINING.getType().equalsIgnoreCase(reqVO.getSourceType());
        int pageNo = reqVO.getPageNo() == null || reqVO.getPageNo() < 1 ? 1 : reqVO.getPageNo();
        int pageSize = reqVO.getPageSize() == null || reqVO.getPageSize() < 1 ? 50 : reqVO.getPageSize();

        long total;
        List<String> pageClipNos;
        if (mining) {
            Long miningTaskId = requireMiningTaskId(reqVO.getSourceRefId());
            MiningRoundDetailResp latestRound = requireLatestSuccessRound(miningTaskId);
            // 直接按轮次分页拉取挖掘平台，仅校验当前页，避免全量拉取
            MiningPlatformResult<MiningClipPageResp> result = miningPlatformFeignClient
                    .pageMiningTaskClips(miningTaskId, latestRound.getRoundNo(), pageNo, pageSize);
            if (result == null || !result.isSuccess() || result.getData() == null) {
                String detail = result == null ? "null"
                        : "code=" + result.getCode() + ",message=" + result.getMessage();
                throw ServiceExceptionUtil.exception(DATASET_MINING_QUERY_FAILED, detail);
            }
            MiningClipPageResp data = result.getData();
            pageClipNos = data.getClipNos() == null ? List.of() : data.getClipNos();
            total = data.getTotal() == null ? (long) pageClipNos.size() : data.getTotal();
        } else {
            List<String> allClipNos = normalizeManualClipNos(reqVO.getClipNoList());
            total = allClipNos.size();
            int from = Math.min((pageNo - 1) * pageSize, allClipNos.size());
            int to = Math.min(from + pageSize, allClipNos.size());
            pageClipNos = from >= to ? List.of() : allClipNos.subList(from, to);
        }

        Map<String, ClipDO> clipByNo = mapClipByNo(clipMapper.selectListByClipNos(pageClipNos));
        boolean annotation = DatasetUsageTypeEnum.ANNOTATION.getType().equalsIgnoreCase(reqVO.getUsageType());
        Set<Long> pingcodeOverlappedClipIds = annotation
                ? findPingcodeOverlappedClipIds(clipByNo.values()) : Collections.emptySet();
        List<DatasetPreviewClipVO> rows = new ArrayList<>(pageClipNos.size());
        for (String clipNo : pageClipNos) {
            rows.add(buildPreviewRow(clipNo, clipByNo.get(clipNo), pingcodeOverlappedClipIds));
        }

        DatasetPreviewPageRespVO resp = new DatasetPreviewPageRespVO();
        resp.setSourceType(reqVO.getSourceType());
        resp.setTotal(total);
        resp.setPageNo(pageNo);
        resp.setPageSize(pageSize);
        resp.setClips(rows);
        return resp;
    }

    private Long requireMiningTaskId(String sourceRefId) {
        if (!StringUtils.hasText(sourceRefId)) {
            throw ServiceExceptionUtil.exception(DATASET_SOURCE_REF_ID_REQUIRED);
        }
        return parseMiningTaskId(sourceRefId);
    }

    private MiningRoundDetailResp requireLatestSuccessRound(Long miningTaskId) {
        // 预览只针对挖掘任务最新轮次：未派发/未跑完时没有可预览数据
        MiningPlatformResult<MiningLatestRoundResp> roundResult = miningPlatformFeignClient
                .getLatestRound(miningTaskId);
        if (roundResult == null || !roundResult.isSuccess() || roundResult.getData() == null) {
            String detail = roundResult == null ? "null"
                    : "code=" + roundResult.getCode() + ",message=" + roundResult.getMessage();
            throw ServiceExceptionUtil.exception(DATASET_MINING_QUERY_FAILED, detail);
        }
        MiningRoundDetailResp latestRound = roundResult.getData().getLatestRound();
        if (latestRound == null) {
            throw ServiceExceptionUtil.exception(DATASET_MINING_TASK_NOT_DISPATCHED);
        }
        if (!"SUCCESS".equalsIgnoreCase(latestRound.getStatus())) {
            throw ServiceExceptionUtil.exception(DATASET_MINING_ROUND_NOT_SUCCESS, latestRound.getStatus());
        }
        return latestRound;
    }

    private List<String> fetchAllMiningClipNos(Long miningTaskId, Integer roundNo) {
        List<String> allClipNos = new ArrayList<>();
        int fetchPage = 1;
        while (true) {
            MiningPlatformResult<MiningClipPageResp> result = miningPlatformFeignClient
                    .pageMiningTaskClips(miningTaskId, roundNo, fetchPage, PREVIEW_FETCH_PAGE_SIZE);
            if (result == null || !result.isSuccess() || result.getData() == null) {
                String detail = result == null ? "null"
                        : "code=" + result.getCode() + ",message=" + result.getMessage();
                throw ServiceExceptionUtil.exception(DATASET_MINING_QUERY_FAILED, detail);
            }
            List<String> nos = result.getData().getClipNos() == null ? List.of() : result.getData().getClipNos();
            allClipNos.addAll(nos);
            if (nos.size() < PREVIEW_FETCH_PAGE_SIZE) {
                break;
            }
            fetchPage++;
        }
        return allClipNos;
    }

    private static List<String> normalizeManualClipNos(List<String> clipNoList) {
        if (clipNoList == null) {
            return List.of();
        }
        return clipNoList.stream().filter(StringUtils::hasText).distinct().collect(Collectors.toList());
    }

    private static Map<String, ClipDO> mapClipByNo(List<ClipDO> clips) {
        return clips.stream().collect(Collectors.toMap(ClipDO::getClipNo, c -> c, (a, b) -> a));
    }

    /**
     * 批量查出与 PingCode 切片时间重叠的日常采集 clip id（SQL 内固定限定 COLLECTION/PINGCODE）
     */
    private Set<Long> findPingcodeOverlappedClipIds(Collection<ClipDO> clips) {
        if (clips.isEmpty()) {
            return Collections.emptySet();
        }
        Set<Long> overlapped = new HashSet<>();
        for (List<ClipDO> batch : ListUtil.partition(new ArrayList<>(clips), OVERLAP_QUERY_BATCH_SIZE)) {
            List<Long> clipIds = batch.stream().map(ClipDO::getId).collect(Collectors.toList());
            overlapped.addAll(clipMapper.selectOverlappedCollectionClipIds(clipIds));
        }
        return overlapped;
    }

    private DatasetPreviewClipVO buildPreviewRow(String clipNo, ClipDO clip, Set<Long> pingcodeOverlappedClipIds) {
        DatasetPreviewClipVO row = new DatasetPreviewClipVO();
        row.setClipNo(clipNo);
        if (clip == null) {
            row.setValid(false);
            row.setRemark("clip 不存在或当前租户不可见");
            return row;
        }
        row.setClipId(clip.getId());
        row.setLifecycleStatus(clip.getLifecycleStatus());
        row.setQualityStatus(clip.getQualityStatus());
        row.setProcessStatus(clip.getProcessStatus());
        row.setLabelStatus(ClipDataConvert.INSTANCE.mapLabelStatus(clip.getLabelStatus()));

        List<String> reasons = new ArrayList<>();
        if (!"STANDARDIZED".equalsIgnoreCase(clip.getProcessStatus())) {
            reasons.add("clip 未标准化（" + clip.getProcessStatus() + "）");
        }
        if (!"ACTIVE".equalsIgnoreCase(clip.getLifecycleStatus())) {
            reasons.add("生命周期状态非 ACTIVE（" + clip.getLifecycleStatus() + "）");
        }
        if (pingcodeOverlappedClipIds.contains(clip.getId())) {
            reasons.add("与pingcode来源的clip时间重叠");
        }
        // 质检状态校验暂时关闭，允许任意质检状态的clip加入数据集（预览接口同步放开）
//        String quality = clip.getQualityStatus() == null ? null : clip.getQualityStatus().toUpperCase();
//        if (quality == null || (!"PASS".equals(quality) && !"WARNING".equals(quality))) {
//            reasons.add("质检状态不满足（" + clip.getQualityStatus() + "），要求 PASS/WARNING");
//        }

        boolean valid = reasons.isEmpty();
        row.setValid(valid);
        row.setRemark(valid ? null : String.join("；", reasons));
        return row;
    }

    private static Long parseMiningTaskId(String sourceRefId) {
        try {
            return Long.parseLong(sourceRefId);
        } catch (NumberFormatException e) {
            throw ServiceExceptionUtil.exception(DATASET_SOURCE_REF_ID_INVALID, sourceRefId);
        }
    }
}

