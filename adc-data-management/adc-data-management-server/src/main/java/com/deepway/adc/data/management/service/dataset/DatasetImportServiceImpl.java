package com.deepway.adc.data.management.service.dataset;

import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetVersionCreateReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetMiningRoundRespVO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetDO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetImportJobDO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetVersionDO;
import com.deepway.adc.data.management.dal.mysql.dataset.DatasetImportJobMapper;
import com.deepway.adc.data.management.dal.mysql.dataset.DatasetMapper;
import com.deepway.adc.data.management.dal.mysql.dataset.DatasetVersionMapper;
import com.deepway.adc.data.management.dal.redis.RedisKeyConstants;
import com.deepway.adc.data.management.enums.dataset.DatasetImportJobStatusEnum;
import com.deepway.adc.data.management.enums.dataset.DatasetSourceTypeEnum;
import com.deepway.adc.data.management.enums.dataset.DatasetStatusEnum;
import com.deepway.adc.data.management.enums.dataset.DatasetUsageTypeEnum;
import com.deepway.adc.data.management.enums.dataset.DatasetVersionStatusEnum;
import com.deepway.adc.data.management.framework.biz.config.DataBizProperties;
import com.deepway.adc.data.management.framework.rpc.mining.MiningClipPageResp;
import com.deepway.adc.data.management.framework.rpc.mining.MiningLatestRoundResp;
import com.deepway.adc.data.management.framework.rpc.mining.MiningPlatformFeignClient;
import com.deepway.adc.data.management.framework.rpc.mining.MiningPlatformResult;
import com.deepway.adc.data.management.framework.rpc.mining.MiningRoundDetailResp;
import com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil;
import com.deepway.adc.framework.tenant.core.context.TenantContextHolder;
import com.deepway.adc.framework.tenant.core.util.TenantUtils;
import lombok.extern.slf4j.Slf4j;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.Executor;
import java.util.concurrent.TimeUnit;

import static com.deepway.adc.data.management.enums.ErrorCodeConstants.*;

/**
 * 数据集异步导入 Service 实现
 *
 * <p>核心流程：</p>
 * <ol>
 *     <li>{@link #createJob} 在业务事务内插入 PENDING 任务</li>
 *     <li>{@link #submitAsync} 提交到独立线程池，事务提交后由调用方触发</li>
 *     <li>{@link #execute} 无事务长流程：CAS 抢占 → 分页 Feign 拉取 → 复用 addItemsByClipNos 写入 → 推进页码 → 完成/失败</li>
 *     <li>排队机制：同步时若版本已有进行中任务，更新轮次任务以 QUEUED 落库；当前任务成功后
 *     {@link #triggerNextQueuedJob} 将最小轮次 QUEUED 晋升为 PENDING 并拉起，保证同版本按轮次串行</li>
 *     <li>{@link #scanAndRecover} 由定时任务每分钟扫描：PENDING 重新提交，RUNNING 心跳超时重置 PENDING，
 *     QUEUED 在同版本无 PENDING/RUNNING 时晋升 PENDING（触发丢失兜底）</li>
 * </ol>
 */
@Service
@Slf4j
public class DatasetImportServiceImpl implements DatasetImportService {

    private static final int MAX_ERROR_MESSAGE_LENGTH = 2000;
    private static final long LOCK_WAIT_SECONDS = 5L;
    // 租约 -1：启用 Redisson 看门狗自动续期，锁随 finally/afterCompletion 主动释放。
    // 导入分页写条目可能耗时，避免固定租约到期锁提前释放导致与发布/移除穿插
    private static final long LOCK_LEASE_SECONDS = -1L;
    // 导入为后台任务，发布持条目锁期间（含 BOS 资产写入）可长等待，避免抢锁失败误判任务 FAILED
    private static final long IMPORT_ITEM_LOCK_WAIT_SECONDS = 120L;

    private final DatasetImportJobMapper importJobMapper;
    private final DatasetItemService datasetItemService;
    private final MiningPlatformFeignClient miningPlatformFeignClient;
    private final DataBizProperties dataBizProperties;
    private final Executor datasetImportExecutor;
    private final DatasetMapper datasetMapper;
    private final DatasetVersionMapper datasetVersionMapper;
    private final DatasetVersionService datasetVersionService;
    private final RedissonClient redissonClient;
    private final DatasetImportService self;

    public DatasetImportServiceImpl(DatasetImportJobMapper importJobMapper,
                                    DatasetItemService datasetItemService,
                                    MiningPlatformFeignClient miningPlatformFeignClient,
                                    DataBizProperties dataBizProperties,
                                    @Qualifier("datasetImportExecutor") Executor datasetImportExecutor,
                                    DatasetMapper datasetMapper,
                                    DatasetVersionMapper datasetVersionMapper,
                                    DatasetVersionService datasetVersionService,
                                    RedissonClient redissonClient,
                                    @Lazy DatasetImportService self) {
        this.importJobMapper = importJobMapper;
        this.datasetItemService = datasetItemService;
        this.miningPlatformFeignClient = miningPlatformFeignClient;
        this.dataBizProperties = dataBizProperties;
        this.datasetImportExecutor = datasetImportExecutor;
        this.datasetMapper = datasetMapper;
        this.datasetVersionMapper = datasetVersionMapper;
        this.datasetVersionService = datasetVersionService;
        this.redissonClient = redissonClient;
        this.self = self;
    }

    @Override
    public DatasetImportJobDO createJob(Long datasetId, Long versionId, String sourceType,
                                        String sourceRefId, String round, String fromRound,
                                        Long tenantId, DatasetImportJobStatusEnum status,
                                        Boolean publish, String publishUseType) {
        DatasetImportJobDO job = new DatasetImportJobDO();
        job.setDatasetId(datasetId);
        job.setVersionId(versionId);
        job.setSourceType(sourceType);
        job.setSourceRefId(sourceRefId);
        job.setRound(round);
        job.setFromRound(fromRound);
        job.setStatus(status == null ? DatasetImportJobStatusEnum.PENDING.getStatus() : status.getStatus());
        job.setTotalCount(0);
        job.setProcessedCount(0);
        job.setSuccessCount(0);
        job.setFailedCount(0);
        job.setPageIndex(1);
        job.setPageSize(dataBizProperties.getMiningPageSize());
        if (tenantId != null) {
            job.setTenantId(tenantId);
        }
        job.setPublish(publish);
        job.setPublishUseType(publishUseType);
        importJobMapper.insert(job);
        log.info("[createJob][datasetId={}, versionId={}, sourceType={}, sourceRefId={}, round={}, fromRound={}, jobId={}]",
                datasetId, versionId, sourceType, sourceRefId, round, fromRound, job.getId());
        return job;
    }

    @Override
    public void submitAsync(Long jobId) {
        try {
            datasetImportExecutor.execute(() -> {
                try {
                    self.execute(jobId);
                } catch (Exception e) {
                    log.error("[submitAsync][异步执行导入异常 jobId={}]", jobId, e);
                }
            });
        } catch (java.util.concurrent.RejectedExecutionException e) {
            // 线程池满，任务已落库为 PENDING，定时任务 scanAndRecover 会兜底拉起
            log.warn("[submitAsync][线程池已满，任务将由定时任务兜底拉起 jobId={}]", jobId);
        }
    }

    @Override
    public void execute(Long jobId) {
        // 1. CAS 抢占 PENDING → RUNNING
        if (!self.casStart(jobId)) {
            log.info("[execute][抢占失败或任务非 PENDING，跳过 jobId={}]", jobId);
            return;
        }
        DatasetImportJobDO job = importJobMapper.selectById(jobId);
        if (job == null) {
            log.warn("[execute][任务不存在 jobId={}]", jobId);
            return;
        }

        // 2. 设置租户上下文
        Long tenantId = job.getTenantId();
        if (tenantId != null) {
            TenantContextHolder.setTenantId(tenantId);
        }
        try {
            doExecute(job);
            // 末页已在 processPageInTransaction 置 SUCCESS：按需自动发布；
            // 发布失败不重试、不置 FAILED，仅记录 errorMessage + error 日志，人工处理
            publishAfterImportIfNeeded(job);
            // 成功结束：触发同版本排队中的下一更新轮次任务（串行，无并发）
            self.triggerNextQueuedJob(job);
        } catch (ImportJobOwnershipLostException e) {
            // 本线程已被僵尸恢复重置且任务被重新抢占：静默退出，不 markFailed、不触发排队（由新执行者负责）
            log.warn("[execute][任务已被重置/重跑，过期线程退出 jobId={}]", jobId);
        } catch (Exception e) {
            log.error("[execute][导入失败 jobId={}, sourceRefId={}]", jobId, job.getSourceRefId(), e);
            if (self.markFailed(job, truncate(e.getMessage()))) {
                // 失败与成功一样释放串行闸门：后续轮次为累计全量拉取，可继续执行；
                // 触发失败时由定时任务兜底晋升
                self.triggerNextQueuedJob(job);
            }
        } finally {
            TenantContextHolder.clear();
        }
    }

    /**
     * 导入完成后按需自动发布（创建数据集时选择发布的数据集）：
     * 发布失败不重试、不置 FAILED（任务仍为 SUCCESS），errorMessage 记录发布失败原因 + error 日志，人工处理
     */
    private void publishAfterImportIfNeeded(DatasetImportJobDO job) {
        if (!Boolean.TRUE.equals(job.getPublish()) || job.getVersionId() == null) {
            return;
        }
        try {
            // 仅仿真数据集随发布指定使用类型（触发预热等），非仿真数据集忽略该字段，与创建/加入路径对齐
            DatasetDO dataset = job.getDatasetId() == null ? null : datasetMapper.selectById(job.getDatasetId());
            String useType = dataset != null
                    && DatasetUsageTypeEnum.SIMULATION.getType().equalsIgnoreCase(dataset.getUsageType())
                    ? job.getPublishUseType() : null;
            datasetVersionService.releaseVersion(job.getVersionId(), useType);
            log.info("[publishAfterImportIfNeeded][导入完成自动发布成功, jobId={}, versionId={}]",
                    job.getId(), job.getVersionId());
        } catch (Exception e) {
            log.error("[publishAfterImportIfNeeded][导入完成自动发布失败, jobId={}, versionId={}]",
                    job.getId(), job.getVersionId(), e);
            importJobMapper.updatePublishError(job.getId(),
                    truncate("导入完成自动发布失败：" + e.getMessage()));
        }
    }

    @Override
    public void triggerNextQueuedJob(DatasetImportJobDO finishedJob) {
        try {
            // 取同版本排队中（QUEUED）的最小轮次任务，CAS 晋升为 PENDING 后再触发；
            // 晋升 CAS 保证重复触发时只有一个生效
            DatasetImportJobDO next = importJobMapper.selectNextQueuedByVersionId(finishedJob.getVersionId());
            if (next == null) {
                return;
            }
            if (importJobMapper.casQueuedToPending(next.getId()) > 0) {
                log.info("[triggerNextQueuedJob][排队任务晋升并触发 jobId={}, versionId={}, round={}]",
                        next.getId(), next.getVersionId(), next.getRound());
                submitAsync(next.getId());
            }
        } catch (Exception e) {
            // 触发失败不影响已完成任务的结果；排队任务由定时任务 scanAndRecover 兜底晋升拉起
            log.error("[triggerNextQueuedJob][触发排队任务失败 finishedJobId={}]", finishedJob.getId(), e);
        }
    }

    private void doExecute(DatasetImportJobDO job) {
        int pageIndex = job.getPageIndex() == null ? 1 : job.getPageIndex();
        int pageSize = job.getPageSize() == null ? dataBizProperties.getMiningPageSize() : job.getPageSize();
        int processed = job.getProcessedCount() == null ? 0 : job.getProcessedCount();
        int success = job.getSuccessCount() == null ? 0 : job.getSuccessCount();

        Integer roundNo = parseRoundNo(job.getRound());
        Long miningTaskId = parseMiningTaskId(job.getSourceRefId());

        while (true) {
            // 分页拉取（事务外 RPC，全程携带锁定的轮次号，防止中途挖掘平台跑完新一轮导致数据错乱）
            MiningPlatformResult<MiningClipPageResp> result = miningPlatformFeignClient
                    .pageMiningTaskClips(miningTaskId, roundNo, pageIndex, pageSize);
            if (result == null || !result.isSuccess() || result.getData() == null) {
                String detail = result == null ? "null"
                        : "code=" + result.getCode() + ",message=" + result.getMessage();
                throw ServiceExceptionUtil.exception(DATASET_IMPORT_PAGE_FAILED, detail);
            }
            MiningClipPageResp data = result.getData();
            List<String> clipNos = data.getClipNos() == null ? Collections.emptyList() : data.getClipNos();

            // 首页回填 total
            Integer total = (pageIndex == 1 && data.getTotal() != null
                    && (job.getTotalCount() == null || job.getTotalCount() == 0))
                    ? data.getTotal().intValue() : null;

            boolean lastPage = clipNos.size() < pageSize;
            int nextPage = lastPage ? pageIndex : pageIndex + 1;

            // 条目写入与进度推进在同一事务内：要么同时生效，要么同时回滚，避免二者不一致。
            // 条目锁（按 versionId，在 addItemsByClipNos 内获取，事务提交后释放）与版本发布互斥
            DatasetItemAddResult pageResult = self.processPageInTransaction(job, clipNos, total,
                    nextPage, processed, success, lastPage);

            processed += clipNos.size();
            // 与 processPageInTransaction 的幂等语义一致：已存在跳过计入成功
            success += pageResult.getAdded() + pageResult.getSkippedExisting();

            log.info("[doExecute][jobId={}, pageIndex={}, pageSize={}, pageClipNo={}, pageAdded={}, pageSkippedExisting={}, pageFailed={}, processed={}, success={}]",
                    job.getId(), pageIndex, pageSize, clipNos.size(), pageResult.getAdded(),
                    pageResult.getSkippedExisting(), pageResult.getFailed(), processed, success);

            if (lastPage) {
                return;
            }
            pageIndex = nextPage;
        }
    }

    @Override
    public int scanAndRecover() {
        // 定时任务切面把租户上下文固定为默认租户，而 dm_dataset_import_job 是带 tenant_id 的租户表：
        // 直接扫描会漏掉其他租户的任务。忽略租户拦截全量扫描，任务被重新执行时由 execute() 按
        // job.tenantId 重置上下文；submitAsync 仅入队，线程本身无租户上下文，不受影响
        return TenantUtils.executeIgnore(() -> {
            int batch = dataBizProperties.getMiningScanBatchSize() == null
                    ? 50 : dataBizProperties.getMiningScanBatchSize();
            int submitted = 0;

            // 1. RUNNING 心跳超时 → CAS 重置为 PENDING（本轮不提交，下一轮再拉起）
            int timeoutSec = dataBizProperties.getMiningHeartbeatTimeoutSec() == null
                    ? 300 : dataBizProperties.getMiningHeartbeatTimeoutSec();
            LocalDateTime threshold = LocalDateTime.now().minusSeconds(timeoutSec);
            List<DatasetImportJobDO> timeoutList = importJobMapper.selectRunningTimeout(threshold, batch);
            for (DatasetImportJobDO job : timeoutList) {
                try {
                    int rows = importJobMapper.casRunningToPendingIfTimeout(job.getId(), threshold);
                    if (rows > 0) {
                        log.warn("[scanAndRecover][僵尸任务重置 PENDING jobId={}, lastHeartbeat={}]",
                                job.getId(), job.getHeartbeatTime());
                    }
                } catch (Exception e) {
                    log.error("[scanAndRecover][重置僵尸任务失败 jobId={}]", job.getId(), e);
                }
            }

            // 2. QUEUED 排队任务晋升：同版本无 PENDING/RUNNING 时（前序任务已结束/触发丢失），
            //    按版本取最小轮次 QUEUED 任务 CAS 晋升为 PENDING
            List<DatasetImportJobDO> queuedList = importJobMapper.selectListByStatus(
                    DatasetImportJobStatusEnum.QUEUED.getStatus(), batch);
            java.util.Set<Long> promotedVersions = new java.util.HashSet<>();
            for (DatasetImportJobDO job : queuedList) {
                if (!promotedVersions.add(job.getVersionId())) {
                    continue; // 每个版本每轮最多晋升一个（最小轮次，列表已按轮次排序）
                }
                try {
                    if (importJobMapper.existsPendingOrRunningByVersionId(job.getVersionId())) {
                        continue;
                    }
                    if (importJobMapper.casQueuedToPending(job.getId()) > 0) {
                        log.info("[scanAndRecover][排队任务晋升 PENDING jobId={}, versionId={}, round={}]",
                                job.getId(), job.getVersionId(), job.getRound());
                    }
                } catch (Exception e) {
                    log.error("[scanAndRecover][排队任务晋升失败 jobId={}]", job.getId(), e);
                }
            }

            // 3. PENDING 任务提交执行
            List<DatasetImportJobDO> pendingList = importJobMapper.selectListByStatus(
                    DatasetImportJobStatusEnum.PENDING.getStatus(), batch);
            for (DatasetImportJobDO job : pendingList) {
                try {
                    submitAsync(job.getId());
                    submitted++;
                } catch (Exception e) {
                    log.error("[scanAndRecover][提交 PENDING 任务失败 jobId={}]", job.getId(), e);
                }
            }
            return submitted;
        });
    }

    @Override
    public DatasetVersionDO syncMiningVersion(Long datasetId, Integer roundNo) {
        DatasetDO dataset = datasetMapper.selectById(datasetId);
        if (dataset == null) {
            throw ServiceExceptionUtil.exception(DATASET_NOT_EXISTS, datasetId);
        }
        if (!DatasetSourceTypeEnum.MINING.getType().equalsIgnoreCase(dataset.getSourceType())) {
            throw ServiceExceptionUtil.exception(DATASET_ONLY_MINING_SUPPORT_SYNC);
        }
        if (!StringUtils.hasText(dataset.getSourceRefId())) {
            throw ServiceExceptionUtil.exception(DATASET_MINING_ROUND_EMPTY);
        }
        // 以最新版本的导入任务为准，
        // 避免 BUILDING 版本正在导入轮次 N 时重复点击同步误判为「有新轮次」；
        // 无任务时回退版本轮次，再回退最新已发布版本轮次
        String fromRound = null;
        if (dataset.getLatestVersionId() != null) {
            DatasetVersionDO latestVersion = datasetVersionMapper.selectById(dataset.getLatestVersionId());
            if (latestVersion != null) {
                DatasetImportJobDO latestJob = importJobMapper.selectLatestByVersionId(latestVersion.getId());
                fromRound = latestJob != null && StringUtils.hasText(latestJob.getRound())
                        ? latestJob.getRound() : latestVersion.getMiningRound();
            }
        }
        if (!StringUtils.hasText(fromRound)) {
            DatasetVersionDO latestReleased = datasetVersionMapper.selectByDatasetIdAndMaxVersionNo(datasetId);
            fromRound = latestReleased == null ? null : latestReleased.getMiningRound();
        }

        String round;
        if (roundNo != null) {
            // 指定轮次：不再查询挖掘任务最新轮次，直接以传入轮次为准；
            // 该轮次是否已导入/正在导入在持锁后判断（见下方）
            round = String.valueOf(roundNo);
        } else {
            // RPC 查询挖掘任务最新轮次（不包在事务内）
            Long miningTaskId = parseMiningTaskId(dataset.getSourceRefId());
            MiningPlatformResult<MiningLatestRoundResp> roundResult = miningPlatformFeignClient
                    .getLatestRound(miningTaskId);
            if (roundResult == null || !roundResult.isSuccess() || roundResult.getData() == null) {
                String detail = roundResult == null ? "null"
                        : "code=" + roundResult.getCode() + ",message=" + roundResult.getMessage();
                throw ServiceExceptionUtil.exception(DATASET_MINING_QUERY_FAILED, detail);
            }
            MiningLatestRoundResp latest = roundResult.getData();
            MiningRoundDetailResp latestRound = latest.getLatestRound();
            if (latestRound == null) {
                throw ServiceExceptionUtil.exception(DATASET_MINING_TASK_NOT_DISPATCHED_SYNC);
            }
            if (!"SUCCESS".equalsIgnoreCase(latestRound.getStatus())) {
                throw ServiceExceptionUtil.exception(DATASET_MINING_ROUND_STATUS_INVALID, latestRound.getStatus());
            }
            round = String.valueOf(latestRound.getRoundNo());
            if (fromRound != null && fromRound.equals(round)) {
                throw ServiceExceptionUtil.exception(DATASET_MINING_NO_NEW_DATA, round);
            }
        }

        // 持版本分布式锁：与手动创建版本/发布互斥；锁内再查 BUILDING/活跃任务，防止并发双提交。
        // 版本创建与导入任务创建放在同一事务，避免「版本建了但任务没建」的孤儿版本。
        RLock lock = redissonClient.getLock(RedisKeyConstants.LOCK_DATASET_VERSION_PREFIX + datasetId);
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
        DatasetImportJobDO job;
        try {
            // 锁内重查状态：冻结/归档数据集只读，禁止同步挖掘
            DatasetDO lockedDataset = datasetMapper.selectById(datasetId);
            if (lockedDataset != null && DatasetStatusEnum.isReadOnly(lockedDataset.getStatus())) {
                throw ServiceExceptionUtil.exception(DATASET_READ_ONLY, "同步挖掘任务");
            }
            // 指定轮次：锁内判断该轮次是否已导入完成 / 正在导入（跨所有版本），给出明确原因；
            // 未导入过则继续走 prepareSyncJobInTx 创建任务（FAILED 任务不计入，允许失败后重导）
            if (roundNo != null) {
                DatasetImportJobDO existRoundJob = importJobMapper.selectLatestByDatasetIdAndRound(datasetId, round);
                if (existRoundJob != null) {
                    if (DatasetImportJobStatusEnum.SUCCESS.getStatus().equalsIgnoreCase(existRoundJob.getStatus())) {
                        throw ServiceExceptionUtil.exception(DATASET_MINING_ROUND_ALREADY_IMPORTED, round);
                    }
                    throw ServiceExceptionUtil.exception(DATASET_MINING_ROUND_IMPORTING, round,
                            buildRoundImportDetail(existRoundJob));
                }
            }
            job = self.prepareSyncJobInTx(datasetId, round, fromRound, TenantContextHolder.getTenantId());
        } finally {
            if (lock.isHeldByCurrentThread()) {
                lock.unlock();
            }
        }

        // 事务已提交：job 非空表示需要立即触发；job 为空表示新轮次已排队（等进行中任务结束后自动触发）或幂等
        if (job != null) {
            submitAsync(job.getId());
        }

        log.info("[syncMiningVersion][datasetId={}, round={}, fromRound={}, jobId={}, queued={}]",
                datasetId, round, fromRound, job == null ? null : job.getId(), job == null);
        // 返回事务提交后刷新的最新版本：新建版本时 latest_version_id 已在事务内更新，
        // 不能复用锁前查询的 dataset 对象（否则会返回上一个版本）；
        // 复用 BUILDING 版本 / 排队 / 幂等场景下，该版本也正是本轮数据要加入的目标版本
        DatasetDO refreshed = datasetMapper.selectById(datasetId);
        return refreshed.getLatestVersionId() == null ? null
                : datasetVersionMapper.selectById(refreshed.getLatestVersionId());
    }

    /**
     * 构建指定轮次导入任务的进行中描述，如「导入中（1200/5000）」「排队等待导入」「等待导入」
     */
    private static String buildRoundImportDetail(DatasetImportJobDO job) {
        if (DatasetImportJobStatusEnum.RUNNING.getStatus().equalsIgnoreCase(job.getStatus())) {
            int processed = job.getProcessedCount() == null ? 0 : job.getProcessedCount();
            int total = job.getTotalCount() == null ? 0 : job.getTotalCount();
            return "导入中" + (total > 0 ? "（" + processed + "/" + total + "）" : "");
        }
        if (DatasetImportJobStatusEnum.QUEUED.getStatus().equalsIgnoreCase(job.getStatus())) {
            return "排队等待导入";
        }
        return "等待导入";
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public DatasetImportJobDO prepareSyncJobInTx(Long datasetId, String round, String fromRound, Long tenantId) {
        DatasetDO dataset = datasetMapper.selectById(datasetId);
        // 目标版本：最新版本为 BUILDING（上次导入完成后未发布）→ 复用；最新版本已发布/尚无版本 →
        // 创建新版本并复制上一版本条目（保证详情统计不因建版清零，导入按 clipNo 去重仅增量写入新 clip）
        DatasetVersionDO version;
        DatasetVersionDO latestVersion = dataset.getLatestVersionId() == null ? null
                : datasetVersionMapper.selectById(dataset.getLatestVersionId());
        if (latestVersion != null
                && DatasetVersionStatusEnum.BUILDING.getStatus().equalsIgnoreCase(latestVersion.getStatus())) {
            version = latestVersion;
        } else {
            DatasetVersionCreateReqVO versionReq = new DatasetVersionCreateReqVO();
            versionReq.setDatasetId(datasetId);
            versionReq.setDescription("挖掘同步版本（" + (fromRound == null ? "初始" : fromRound + "→" + round) + "）");
            version = datasetVersionService.getOrCreateBuildingVersion(versionReq);
        }

        // 同轮次已有未失败任务（排队/进行中/已完成）→ 幂等，不重复创建
        if (importJobMapper.existsByVersionIdAndRound(version.getId(), round)) {
            log.info("[prepareSyncJobInTx][轮次 {} 任务已存在，幂等返回 datasetId={}, versionId={}]",
                    round, datasetId, version.getId());
            return null;
        }

        // 任务的 fromRound 取同版本实际最大轮次任务（排队/进行中/已完成），无则回退到已发布版本轮次
        DatasetImportJobDO latestJob = importJobMapper.selectLatestByVersionId(version.getId());
        String jobFromRound = latestJob != null && StringUtils.hasText(latestJob.getRound())
                ? latestJob.getRound() : fromRound;

        // 版本已有进行中/排队任务：新轮次任务以 QUEUED 状态插入（不触发、不被定时任务调度），
        // 等进行中任务成功结束后由 triggerNextQueuedJob 晋升为 PENDING 并按轮次顺序拉起
        DatasetImportJobDO activeJob = importJobMapper.selectActiveByVersionId(version.getId());
        if (activeJob != null) {
            // 创建即发布：当前轮次带自动发布标记，发布完成前版本封闭，禁止挂入新轮次同步任务
            if (Boolean.TRUE.equals(activeJob.getPublish())) {
                throw ServiceExceptionUtil.exception(DATASET_SYNC_BLOCKED_BY_PUBLISH, version.getVersionNo());
            }
            DatasetImportJobDO queued = createJob(datasetId, version.getId(),
                    dataset.getSourceType(), dataset.getSourceRefId(), round, jobFromRound, tenantId,
                    DatasetImportJobStatusEnum.QUEUED, null, null);
            log.info("[prepareSyncJobInTx][新轮次排队等待触发 jobId={}, versionId={}, round={}, fromRound={}]",
                    queued.getId(), version.getId(), round, jobFromRound);
            return null;
        }

        // 无进行中任务：正常创建 PENDING 并返回，由调用方立即触发
        return createJob(datasetId, version.getId(),
                dataset.getSourceType(), dataset.getSourceRefId(), round, jobFromRound, tenantId,
                DatasetImportJobStatusEnum.PENDING, null, null);
    }

    @Override
    public DatasetMiningRoundRespVO getLatestRoundIfNewer(Long datasetId) {
        DatasetDO dataset = datasetMapper.selectById(datasetId);
        if (dataset == null) {
            throw ServiceExceptionUtil.exception(DATASET_NOT_EXISTS, datasetId);
        }
        if (!DatasetSourceTypeEnum.MINING.getType().equalsIgnoreCase(dataset.getSourceType())) {
            throw ServiceExceptionUtil.exception(DATASET_ONLY_MINING_SUPPORT_SYNC);
        }
        if (!StringUtils.hasText(dataset.getSourceRefId())) {
            throw ServiceExceptionUtil.exception(DATASET_MINING_ROUND_EMPTY);
        }

        // 数据集最新版本已覆盖/正在同步的最大挖掘轮次（以导入任务为准）：
        // SUCCESS 任务回填版本轮次；PENDING/RUNNING（含排队中）任务代表该轮次已在同步，
        // 均视为已覆盖，避免重复提示；FAILED 任务不计入
        String latestVersionRound = null;
        if (dataset.getLatestVersionId() != null) {
            DatasetVersionDO latestVersion = datasetVersionMapper.selectById(dataset.getLatestVersionId());
            if (latestVersion != null) {
                DatasetImportJobDO latestJob = importJobMapper.selectLatestByVersionId(latestVersion.getId());
                latestVersionRound = latestJob != null && StringUtils.hasText(latestJob.getRound())
                        ? latestJob.getRound() : latestVersion.getMiningRound();
            }
        }

        Long miningTaskId = parseMiningTaskId(dataset.getSourceRefId());
        MiningPlatformResult<MiningLatestRoundResp> roundResult;
        try {
            roundResult = miningPlatformFeignClient.getLatestRound(miningTaskId);
        } catch (Exception e) {
            // 角标仅为提示，挖掘平台抖动时降级为无新轮次，避免页面报错
            log.warn("[getLatestRoundIfNewer][查询挖掘最新轮次异常，降级返回 null datasetId={}]", datasetId, e);
            return null;
        }
        if (roundResult == null || !roundResult.isSuccess() || roundResult.getData() == null) {
            String detail = roundResult == null ? "null"
                    : "code=" + roundResult.getCode() + ",message=" + roundResult.getMessage();
            log.warn("[getLatestRoundIfNewer][查询挖掘最新轮次失败，降级返回 null datasetId={}, detail={}]", datasetId, detail);
            return null;
        }
        MiningLatestRoundResp latest = roundResult.getData();
        MiningRoundDetailResp latestRound = latest.getLatestRound();
        if (latestRound == null || latestRound.getRoundNo() == null) {
            // 任务尚未派发，无新轮次
            return null;
        }
        // 最新轮次未跑完（非 SUCCESS）时不可同步，不提示
        if (!"SUCCESS".equalsIgnoreCase(latestRound.getStatus())) {
            return null;
        }
        String taskLatestRound = String.valueOf(latestRound.getRoundNo());
        if (taskLatestRound.equals(latestVersionRound)) {
            // 最新版本已对齐挖掘任务最新轮次
            return null;
        }

        DatasetMiningRoundRespVO vo = new DatasetMiningRoundRespVO();
        vo.setTaskNo(latest.getTaskNo());
        vo.setTaskName(latest.getTaskName());
        vo.setTaskStatus(latest.getStatus());
        vo.setTotalHitCount(latest.getTotalHitCount());
        vo.setTotalRounds(latest.getTotalRounds());
        vo.setRoundNo(latestRound.getRoundNo());
        vo.setRoundStatus(latestRound.getStatus());
        vo.setRoundHitCount(latestRound.getHitCount());
        vo.setRoundIncrementCount(latestRound.getIncrementCount());
        vo.setRoundStartTime(latestRound.getStartTime());
        vo.setRoundEndTime(latestRound.getEndTime());
        return vo;
    }


    /**
     *
     * 判断是否进行执行导入挖掘任务
     * @param jobId
     * @return
     */
    @Override
    public boolean casStart(Long jobId) {
        return importJobMapper.casPendingToRunning(jobId, LocalDateTime.now()) > 0;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public DatasetItemAddResult processPageInTransaction(DatasetImportJobDO job, List<String> clipNos, Integer total,
                                        int nextPage, int processedBefore, int successBefore,
                                        boolean lastPage) {
        LocalDateTime now = LocalDateTime.now();
        int clipNoCount = clipNos == null ? 0 : clipNos.size();
        // 导入路径给长锁等待：发布持条目锁期间（含 BOS 资产写入）排队等待，超时才判失败；
        // 锁在事务提交后释放（addItemsByClipNos 内注册 afterCompletion）
        DatasetItemAddResult addResult = clipNoCount > 0
                ? datasetItemService.addItemsByClipNos(job.getVersionId(), clipNos,
                        IMPORT_ITEM_LOCK_WAIT_SECONDS, LOCK_LEASE_SECONDS)
                : new DatasetItemAddResult();

        int processed = processedBefore + clipNoCount;
        // 幂等语义：已存在条目（重复导入/僵尸恢复重跑同页）计入成功而非失败，避免 failedCount 虚高
        int success = successBefore + addResult.getAdded() + addResult.getSkippedExisting();

        // fencing：仅当本线程仍是任务所有者（未被僵尸恢复重置/未被其他线程重新抢占）时才推进进度；
        // 写入 0 行说明所有权已丢失，抛异常回滚本页（含条目写入），由重跑线程重做该页。
        // total/status/endTime 传 NULL 时由 SQL COALESCE 保留原值
        int rows = importJobMapper.casUpdateProgress(job.getId(), job.getStartTime(),
                nextPage, processed, success, processed - success, now, total,
                lastPage ? DatasetImportJobStatusEnum.SUCCESS.getStatus() : null,
                lastPage ? now : null);
        if (rows == 0) {
            throw new ImportJobOwnershipLostException(job.getId());
        }

        // 末页回填版本的挖掘轮次号：仅当本轮次更大时更新，
        // 防止高轮次已导入后补导低轮次把版本轮次标记回退
        if (lastPage && StringUtils.hasText(job.getRound()) && job.getVersionId() != null) {
            datasetVersionMapper.updateMiningRoundIfGreater(job.getVersionId(), job.getRound());
        }
        return addResult;
    }

    @Override
    public boolean markFailed(DatasetImportJobDO job, String errorMessage) {
        String errorMsg = truncate(errorMessage);
        LocalDateTime endTime = LocalDateTime.now();
        // CAS：仅当任务仍为 RUNNING 且 start_time 未变（未被超时重置并重跑）时才置 FAILED
        int rows = importJobMapper.casMarkFailed(job.getId(), job.getStartTime(), errorMsg, endTime);
        if (rows > 0) {
            log.warn("[markFailed][导入失败 jobId={}, error={}]", job.getId(), errorMessage);
            return true;
        }
        log.warn("[markFailed][任务已被重置或重跑，丢弃失败结果 jobId={}]", job.getId());
        return false;
    }

    private static String truncate(String msg) {
        if (msg == null) {
            return null;
        }
        return msg.length() > MAX_ERROR_MESSAGE_LENGTH
                ? msg.substring(0, MAX_ERROR_MESSAGE_LENGTH)
                : msg;
    }

    private static Long parseMiningTaskId(String sourceRefId) {
        try {
            return Long.parseLong(sourceRefId);
        } catch (NumberFormatException e) {
            throw ServiceExceptionUtil.exception(DATASET_SOURCE_REF_ID_INVALID, sourceRefId);
        }
    }

    private static Integer parseRoundNo(String round) {
        if (!StringUtils.hasText(round)) {
            return null;
        }
        try {
            return Integer.parseInt(round);
        } catch (NumberFormatException e) {
            throw ServiceExceptionUtil.exception(DATASET_ROUND_INVALID, round);
        }
    }

}
