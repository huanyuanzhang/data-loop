package com.deepway.adc.data.management.service.dataset;

import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetMiningRoundRespVO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetImportJobDO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetVersionDO;
import com.deepway.adc.data.management.enums.dataset.DatasetImportJobStatusEnum;

import java.time.LocalDateTime;

/**
 * 数据集异步导入 Service
 */
public interface DatasetImportService {

    /**
     * 创建导入任务
     *
     * @param round          本次导入锁定的轮次号（MINING 来源必填）
     * @param fromRound      上一轮次号（增量同步时记录来源，可为 null）
     * @param status         初始状态：PENDING（可立即调度）或 QUEUED（排队中，等待前序轮次完成后晋升）
     * @param publish        导入完成后是否自动发布（创建数据集时选择发布时传入，增量同步场景传 null）
     * @param publishUseType 自动发布使用类型：SIMULATION | REPLAY（仅仿真数据集需要，可为 null）
     */
    DatasetImportJobDO createJob(Long datasetId, Long versionId, String sourceType,
                                 String sourceRefId, String round, String fromRound,
                                 Long tenantId, DatasetImportJobStatusEnum status,
                                 Boolean publish, String publishUseType);

    /**
     * 异步提交执行（使用 datasetImportExecutor）
     */
    void submitAsync(Long jobId);

    /**
     * 同步执行导入（长流程，无事务）
     */
    void execute(Long jobId);

    /**
     * 扫描并恢复：PENDING 提交执行；RUNNING 心跳超时重置 PENDING
     *
     * @return 本轮提交的任务数
     */
    int scanAndRecover();

    /**
     * CAS 抢占：PENDING → RUNNING
     *
     * @return true 表示抢占成功
     */
    boolean casStart(Long jobId);

    /**
     * 标记任务失败（CAS：仅当任务仍为 RUNNING 且 start_time 未变时生效，
     * 防止僵尸线程把已被超时重置并重跑的任务误覆盖为 FAILED）
     *
     * @return true 表示本次调用成功将任务置为 FAILED；false 表示任务已被重置/重跑，失败结果被丢弃
     */
    boolean markFailed(DatasetImportJobDO job, String errorMessage);

    /**
     * 当前轮次任务成功结束后触发：将同版本排队中（QUEUED）的最小轮次任务晋升为 PENDING 并拉起；
     * 无排队任务则不处理。
     */
    void triggerNextQueuedJob(DatasetImportJobDO finishedJob);

    /**
     * 处理单页导入（事务内执行）：写入本页数据集条目 + 更新任务进度；
     * 末页时同时将任务置为 SUCCESS 并回填版本挖掘轮次号。
     * RPC 分页拉取在事务外完成，本方法只落库，保证条目与进度同成功同回滚。
     *
     * @param job             导入任务
     * @param clipNos         本页 clipNo 列表
     * @param total           首页回填的总命中数，非首页传 null
     * @param nextPage        下一页码（末页等于当前页码）
     * @param processedBefore 本页之前累计已处理数
     * @param successBefore   本页之前累计成功数
     * @param lastPage        是否最后一页
     * @return 本页三类结果（实际新增 / 已存在跳过 / 校验失败）
     */
    DatasetItemAddResult processPageInTransaction(DatasetImportJobDO job, java.util.List<String> clipNos, Integer total,
                                                  int nextPage, int processedBefore, int successBefore,
                                                  boolean lastPage);

    /**
     * 同步 MINING 来源数据集：创建空新版本并异步全量拉取挖掘任务 clipNo。
     *
     * @param datasetId 数据集 ID
     * @param roundNo   指定同步的挖掘轮次号；为 null 时同步挖掘任务最新轮次
     */
    DatasetVersionDO syncMiningVersion(Long datasetId, Integer roundNo);

    /**
     * 锁内事务：选定/创建目标版本并创建导入任务，版本与任务同事务提交。
     * 目标版本已有进行中/排队任务时，新轮次任务仅插入 queue 排队（不触发），返回 null；
     * 否则创建任务并返回（由调用方触发）。同轮次已有未失败任务时幂等返回 null。
     * 进行中任务带自动发布标记（创建即发布）时抛 {@code DATASET_SYNC_BLOCKED_BY_PUBLISH}，发布完成前禁止同步新轮次。
     * 仅供 {@link #syncMiningVersion} 在持有版本分布式锁后通过代理调用，勿直接调用。
     *
     * @return 需要立即触发的新任务；排队/幂等场景返回 null
     */
    DatasetImportJobDO prepareSyncJobInTx(Long datasetId, String round, String fromRound, Long tenantId);

    /**
     * 检查挖掘任务最新轮次与数据集最新版本轮次：
     * 最新版本轮次落后于挖掘任务最新轮次时，返回最新轮次情况；一致（或无更新）时返回 null
     */
    DatasetMiningRoundRespVO getLatestRoundIfNewer(Long datasetId);

}
