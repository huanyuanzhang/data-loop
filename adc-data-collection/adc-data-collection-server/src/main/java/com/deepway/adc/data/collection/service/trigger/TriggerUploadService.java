package com.deepway.adc.data.collection.service.trigger;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baidubce.services.bos.BosClient;
import com.baidubce.services.bos.model.BosObjectSummary;
import com.baidubce.services.bos.model.ListObjectsRequest;
import com.baidubce.services.bos.model.ListObjectsResponse;
import com.deepway.adc.data.collection.controller.admin.bos.vo.BosCredentialsVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerUploadAllStatusReqVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerUploadFilePageReqVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerUploadFilesReqVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerUploadSingleStatusReqVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerUploadTaskPageReqVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerUploadTaskReqVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.UploadRuleEffectivePolicyVO;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerDefDO;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerEventDO;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerUploadFileDO;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerUploadTaskDO;
import com.deepway.adc.data.collection.dal.postgresql.trigger.TriggerDataMapper;
import com.deepway.adc.data.collection.dal.postgresql.trigger.TriggerDefMapper;
import com.deepway.adc.data.collection.dal.postgresql.trigger.TriggerEventMapper;
import com.deepway.adc.data.collection.dal.postgresql.trigger.TriggerUploadFileMapper;
import com.deepway.adc.data.collection.dal.postgresql.trigger.TriggerUploadTaskMapper;
import com.deepway.adc.data.collection.enums.trigger.TriggerConstants;
import com.deepway.adc.data.collection.enums.trigger.TriggerEventStatus;
import com.deepway.adc.data.collection.enums.trigger.TriggerFileStatus;
import com.deepway.adc.data.collection.enums.trigger.TriggerRedisKeyConstants;
import com.deepway.adc.data.collection.enums.trigger.TriggerTaskStatus;
import com.deepway.adc.data.collection.enums.trigger.UploadRuleLimitAction;
import com.deepway.adc.data.collection.framework.bos.config.BosProperties;
import com.deepway.adc.data.collection.mq.message.TriggerUploadCompletedMessage;
import com.deepway.adc.data.collection.mq.producer.DataLakeEventProducer;
import com.deepway.adc.data.collection.util.BosUtil;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.fasterxml.jackson.databind.JsonNode;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.util.CollectionUtils;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;

import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.dataType;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.defaultString;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.fileName;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.firstText;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.intValue;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.nodeValue;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.now;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.textValue;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.toEpochMilli;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.toLocalDateTime;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.toLong;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.toStringList;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.tryLock;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.unlock;
import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.invalidParamException;

/**
 * Trigger 上传域服务：上传任务/文件的创建、状态聚合、车端交互与数据入湖。
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class TriggerUploadService {

    /**
     * 车端未指定 max_tasks 时单次返回的待上传任务数。
     */
    private static final int UPLOAD_FILES_DEFAULT_MAX_TASKS = 5;

    /**
     * 待上传文件列表单次返回任务数上限，避免一次下行消息过大。
     */
    private static final int UPLOAD_FILES_MAX_TASKS_LIMIT = 20;

    /**
     * 单个任务通过 upload/files 最多下发次数，超过后不再下发。
     */
    private static final int UPLOAD_FILES_MAX_DELIVER_COUNT = 3;

    /**
     * 文件列表下载地址过期时间：-1 表示长期有效。
     */
    private static final int DOWNLOAD_URL_EXPIRATION_SECONDS = -1;

    /**
     * skippedFiles 中用于标注跳过原因的内部键，不来自车端上报数据。
     */
    private static final String SKIP_REASON_KEY = "_skip_reason";

    private final TriggerEventMapper triggerEventMapper;
    private final TriggerUploadTaskMapper triggerUploadTaskMapper;
    private final TriggerUploadFileMapper triggerUploadFileMapper;
    private final TriggerDefMapper triggerDefMapper;
    private final RedissonClient redissonClient;
    private final BosUtil bosUtil;
    private final BosProperties bosProperties;
    private final DataLakeEventProducer dataLakeEventProducer;
    private final TriggerEventHistoryService triggerEventHistoryService;
    private final TriggerDownlinkPublisher downlinkPublisher;
    private final TriggerOperatorResolver operatorResolver;
    private final UploadRuleEnginePolicyService uploadRuleEnginePolicyService;

    @Transactional(rollbackFor = Exception.class)
    public TriggerUploadTaskDO createUploadTask(String eventId, TriggerUploadTaskReqVO reqVO) {
        return withUploadTaskCreateLock(eventId, () -> {
            TriggerEventDO event = requireTriggerEvent(eventId);
            TriggerUploadTaskDO exists = findUploadTaskByEventId(eventId);
            if (exists != null) {
                insertMissingUploadFiles(exists, event.getFileListJson());
                markUploadTaskCreated(event, true);
                triggerEventHistoryService.uploadTaskExists(event, exists);
                return exists;
            }
            UploadDecision decision = decideUpload(event, reqVO);
            return doCreateUploadTask(event, decision, true);
        });
    }

    /**
     * 新建上传任务：允许上传时插入 PENDING 文件并下发 upload/auth；跳过时全部文件以 SKIPPED 落库，不下发。
     *
     * @param applyRefEventRules 是否应用引用事件规则（复制引用文件状态 + 过滤已有文件）。
     *                           首次建任务时为 true；已有任务的全量重传复用原 task。
     */
    private TriggerUploadTaskDO doCreateUploadTask(TriggerEventDO event, UploadDecision decision, boolean applyRefEventRules) {
        String eventId = event.getEventId();
        int existingTaskCount = triggerUploadTaskMapper.selectCount(
                Wrappers.<TriggerUploadTaskDO>lambdaQuery()
                        .eq(TriggerUploadTaskDO::getEventId, eventId)
                        .ne(TriggerUploadTaskDO::getDeleted, true)
        ).intValue();
        String taskId = "task-%s-%04d".formatted(eventId, existingTaskCount + 1);
        String operator = operatorResolver.currentOperatorName();


        TriggerUploadTaskDO task = TriggerUploadTaskDO.builder()
                .taskId(taskId)
                .eventId(eventId)
                .vehicleId(event.getVehicleId())
                .uploadPriority(decision.allowed() ? decision.uploadPriority() : "high")
                .uploadStrategyJson(decision.allowed() ? decision.uploadStrategy() : null)
                .taskStatus(TriggerTaskStatus.PENDING)
                .totalFiles(event.getFileListJson() == null ? 0 : event.getFileListJson().size())
                .completedFiles(0)
                .failedFiles(0)
                .creator(operator)
                .updater(operator)
                .tenantId(TriggerConstants.DEFAULT_TENANT_ID)
                .deleted(false)
                .build();
        triggerUploadTaskMapper.insert(task);

        // 文件落库：允许上传时按决策分 PENDING/SKIPPED；跳过时全部 SKIPPED
        if (decision.allowed()) {
            insertMissingUploadFiles(task, decision.files());
            insertSkippedUploadFiles(task, decision.skippedFiles());
        } else {
            if (!CollectionUtils.isEmpty(event.getFileListJson())) {
                for (Map<String, Object> source : event.getFileListJson()) {
                    String filePath = Objects.toString(source.get("file_path"), null);
                    if (!StringUtils.hasText(filePath)) {
                        continue;
                    }
                    TriggerUploadFileDO file = TriggerUploadFileDO.builder()
                            .taskId(task.getTaskId())
                            .eventId(task.getEventId())
                            .filePath(filePath)
                            .fileName(fileName(filePath))
                            .fileSize(toLong(source.get("file_size")))
                            .fileType(Objects.toString(source.get("file_type"), null))
                            .uploadStatus(TriggerFileStatus.SKIPPED)
                            .errorMessage("跳过上传: " + decision.reason())
                            .completedTime(now())
                            .build();
                    try {
                        triggerUploadFileMapper.insert(file);
                    } catch (DataIntegrityViolationException e) {
                        log.warn("doCreateUploadTask,文件记录已存在跳过插入,taskId={},filePath={}", task.getTaskId(), filePath);
                    }
                }
            }
        }

        // refEventIds 存在时：复制引用事件文件的状态，避免 PENDING 永久卡住
        if (decision.allowed() && applyRefEventRules && !CollectionUtils.isEmpty(event.getRefEventIds())) {
            syncRefEventFileStates(task, event.getRefEventIds());
        }

        // 更新事件状态：允许上传→UPLOADING，跳过→REJECTED_UPLOAD
        event.setEventStatus(decision.allowed() ? TriggerEventStatus.UPLOADING : TriggerEventStatus.REJECTED_UPLOAD);
        event.setUploadTaskCreated(true);
        triggerEventMapper.updateById(event);
        triggerEventHistoryService.uploadTaskCreated(event, task);

        if (!decision.allowed()) {
            log.info("doCreateUploadTask,上传已跳过,eventId={},taskId={},reason={},files={}",
                    eventId, taskId, decision.reason(), event.getFileListJson() == null ? 0 : event.getFileListJson().size());
            return task;
        }

        // 上传规则引擎配额：任务创建成功即计入已用额度，与建任务同事务，回滚时额度一起回滚不白扣
        uploadRuleEnginePolicyService.increaseUsage(decision.quota(), sumFileSize(decision.files()));

        // 申请 STS 并下发 upload/auth
        String uploadPrefix = buildTriggerUploadPrefix("L4", event.getVehicleId(), event.getEventId(), event.getTriggerTime());
        BosCredentialsVO credentials = requestTriggerStsCredentials(uploadPrefix);
        task.setStsMetaJson(buildStsMeta(credentials, uploadPrefix));

        List<Map<String, Object>> filesToSend = decision.files();
        if (applyRefEventRules && !CollectionUtils.isEmpty(event.getRefEventIds())) {
            filesToSend = filterFilesByRefEvent(event.getRefEventIds(), filesToSend);
            log.info("doCreateUploadTask,引用事件文件过滤,eventId={},refEventIds={},total={},afterFilter={}", event.getEventId(), event.getRefEventIds(), decision.files().size(), filesToSend.size());
            if (filesToSend.isEmpty()) {
                triggerUploadTaskMapper.updateById(task);
                return task;
            }
        }
        try {
            publishUploadAuth(task, event, filesToSend, credentials, uploadPrefix);
            task.setTaskStatus(TriggerTaskStatus.AUTHORIZED);
            task.setUpdater(operatorResolver.currentOperatorName());
            triggerUploadTaskMapper.updateById(task);
            triggerEventHistoryService.uploadAuthSent(event, task);
        } catch (RuntimeException e) {
            triggerUploadTaskMapper.updateById(task);
            triggerEventHistoryService.uploadAuthFailed(event, task, e.getMessage());
            throw e;
        }
        return task;
    }

    /**
     * 手动重试上传：基于事件当前的最新任务重新下发 upload/files。
     * <p>
     * 多次重试都落在同一个 taskId 上，车端后续的状态回执与入湖记录不会分散到多个任务。
     */
    @Transactional(rollbackFor = Exception.class)
    public TriggerUploadTaskDO resendUploadAuth(String eventId, TriggerUploadTaskReqVO reqVO) {
        TriggerEventDO event = requireTriggerEvent(eventId);
        TriggerUploadTaskDO task = findUploadTaskByEventId(eventId);
        if (task == null) {
            // 上报时上传决策未通过或定时补偿还没跑到，此时人工触发等价于首次创建
            log.info("resendUploadAuth,事件尚无上传任务回落到新建,eventId={},vehicleId={}", eventId, event.getVehicleId());
            return createUploadTask(eventId, reqVO);
        }
        return resendUploadTask(event, task, false);
    }

    private TriggerUploadTaskDO resendUploadTask(TriggerEventDO event, TriggerUploadTaskDO task, boolean resetCompletedFiles) {
        List<TriggerUploadFileDO> resendFiles = listUnfinishedUploadFiles(task.getTaskId());
        if (resetCompletedFiles) {
            insertMissingUploadFiles(task, event.getFileListJson());
            resendFiles = listReuploadableFiles(task.getTaskId());
        }
        if (resendFiles.isEmpty()) {
            // 人工入口不静默返回，直接报错让前端能展示原因
            throw invalidParamException("任务已无未完成文件，无需重新下发待上传文件列表: eventId={}, taskId={}", event.getEventId(), task.getTaskId());
        }
        return doResendFiles(event, task, resendFiles);
    }

    /**
     * 文件级别重新上传：按指定 filePath 列表重传，下发协议与任务级重传完全一致。
     * <p>
     * 与任务级重传的区别：任务级只重发失败/超时的文件（跳过文件不重发）；
     * 文件级无视原状态，指定的文件哪怕是 SKIPPED 也会重置为 PENDING 并下发。
     */
    @Transactional(rollbackFor = Exception.class)
    public TriggerUploadTaskDO resendUploadFiles(String eventId, List<String> filePaths) {
        TriggerEventDO event = requireTriggerEvent(eventId);
        TriggerUploadTaskDO task = findUploadTaskByEventId(eventId);
        if (task == null) {
            throw invalidParamException("事件尚无上传任务，无法按文件重传: eventId={}", eventId);
        }
        List<TriggerUploadFileDO> matched = triggerUploadFileMapper.selectList(Wrappers.<TriggerUploadFileDO>lambdaQuery()
                .eq(TriggerUploadFileDO::getTaskId, task.getTaskId())
                .in(TriggerUploadFileDO::getFilePath, filePaths)
                .orderByAsc(TriggerUploadFileDO::getId));
        if (matched.isEmpty()) {
            throw invalidParamException("指定的文件路径在任务中不存在: eventId={}, taskId={}, filePaths={}",
                    eventId, task.getTaskId(), filePaths);
        }
        List<String> foundPaths = matched.stream().map(TriggerUploadFileDO::getFilePath).toList();
        List<String> notFound = filePaths.stream().filter(p -> !foundPaths.contains(p)).toList();
        if (!notFound.isEmpty()) {
            log.warn("resendUploadFiles,部分文件路径未匹配已忽略,eventId={},taskId={},notFound={}", eventId, task.getTaskId(), notFound);
        }
        return doResendFiles(event, task, matched);
    }

    /**
     * 重传核心逻辑：申请 STS、重置文件、下发 upload/files、更新任务与事件状态。
     * <p>
     * 任务级与文件级重传共用，保证下发协议格式一致。
     */
    private TriggerUploadTaskDO doResendFiles(TriggerEventDO event, TriggerUploadTaskDO task, List<TriggerUploadFileDO> resendFiles) {
        String uploadPrefix = resolveUploadPrefix(task, event);
        BosCredentialsVO credentials = requestTriggerStsCredentials(uploadPrefix);
        TriggerTaskStatus previousStatus = task.getTaskStatus();
        resetFilesForResend(resendFiles);
        resendFiles = listPendingUploadFiles(task.getTaskId());
        triggerEventHistoryService.uploadTaskRetry(task);
        try {
            publishUploadFilesResponse(task.getVehicleId(), List.of(buildUploadFilesPayloadItem(event, task, resendFiles, credentials, uploadPrefix)), null);
        } catch (RuntimeException e) {
            triggerEventHistoryService.uploadAuthFailed(event, task, e.getMessage());
            throw e;
        }
        task.setStsMetaJson(buildStsMeta(credentials, uploadPrefix));
        task.setTaskStatus(TriggerTaskStatus.AUTHORIZED);
        task.setFailedFiles(0);
        task.setUpdater(operatorResolver.currentOperatorName());
        triggerUploadTaskMapper.updateById(task);
        event.setEventStatus(TriggerEventStatus.UPLOADING);
        triggerEventMapper.updateById(event);
        triggerEventHistoryService.uploadAuthSent(event, task);
        log.info("doResendFiles,重新下发待上传文件列表,eventId={},taskId={},previousTaskStatus={},resendFiles={}", event.getEventId(), task.getTaskId(), previousStatus, resendFiles.size());
        return task;
    }

    /**
     * 查任务中仍需上传的文件：已完成和已跳过的不再重传。
     */
    private List<TriggerUploadFileDO> listUnfinishedUploadFiles(String taskId) {
        return triggerUploadFileMapper.selectList(Wrappers.<TriggerUploadFileDO>lambdaQuery()
                .eq(TriggerUploadFileDO::getTaskId, taskId)
                .in(TriggerUploadFileDO::getUploadStatus,
                        TriggerFileStatus.PENDING,
                        TriggerFileStatus.FAILED)
                .orderByAsc(TriggerUploadFileDO::getId));
    }

    /**
     * 全量重新上传复用当前 task，云端策略跳过的文件仍保持 SKIPPED，不再下发。
     */
    private List<TriggerUploadFileDO> listReuploadableFiles(String taskId) {
        return triggerUploadFileMapper.selectList(Wrappers.<TriggerUploadFileDO>lambdaQuery()
                .eq(TriggerUploadFileDO::getTaskId, taskId)
                .ne(TriggerUploadFileDO::getUploadStatus, TriggerFileStatus.SKIPPED)
                .orderByAsc(TriggerUploadFileDO::getId));
    }

    /**
     * 把待重传文件重置回 PENDING 并清掉上次的失败信息。
     * <p>
     * 不重置的话文件仍停在 FAILED，{@link #repairUploadTaskStatus} 会按文件表
     * 把任务立刻打回 FAILED，手动重试等于没生效。
     */
    private void resetFilesForResend(List<TriggerUploadFileDO> files) {
        triggerUploadFileMapper.update(null, Wrappers.<TriggerUploadFileDO>lambdaUpdate()
                .set(TriggerUploadFileDO::getUploadStatus, TriggerFileStatus.PENDING.getCode())
                .set(TriggerUploadFileDO::getErrorMessage, null)
                .set(TriggerUploadFileDO::getCompletedTime, null)
                .in(TriggerUploadFileDO::getId, files.stream().map(TriggerUploadFileDO::getId).toList()));
    }

    public PageResult<TriggerUploadTaskDO> listUploadTasks(TriggerUploadTaskPageReqVO reqVO) {
        LambdaQueryWrapper<TriggerUploadTaskDO> query = buildUploadTaskQuery(reqVO);
        if (StringUtils.hasText(reqVO.getProjectLevel())) {
            List<TriggerUploadTaskDO> records = triggerUploadTaskMapper.selectList(query).stream()
                    .filter(task -> uploadTaskProjectMatched(task, reqVO.getProjectLevel()))
                    .toList();
            int fromIndex = Math.min((reqVO.getPageNo() - 1) * reqVO.getPageSize(), records.size());
            int toIndex = Math.min(fromIndex + reqVO.getPageSize(), records.size());
            return new PageResult<>(records.subList(fromIndex, toIndex), (long) records.size());
        }
        Page<TriggerUploadTaskDO> page = triggerUploadTaskMapper.selectPage(new Page<>(reqVO.getPageNo(), reqVO.getPageSize()), query);
        return new PageResult<>(page.getRecords(), page.getTotal());
    }

    public TriggerUploadTaskDO getUploadTask(String taskId) {
        return triggerUploadTaskMapper.selectOne(Wrappers.<TriggerUploadTaskDO>lambdaQuery()
                .eq(TriggerUploadTaskDO::getTaskId, taskId)
                .ne(TriggerUploadTaskDO::getDeleted, true));
    }

    public PageResult<TriggerUploadFileDO> listUploadFiles(TriggerUploadFilePageReqVO reqVO) {
        LambdaQueryWrapper<TriggerUploadFileDO> query = Wrappers.lambdaQuery();
        query.eq(StringUtils.hasText(reqVO.getTaskId()), TriggerUploadFileDO::getTaskId, reqVO.getTaskId())
                .eq(StringUtils.hasText(reqVO.getEventId()), TriggerUploadFileDO::getEventId, reqVO.getEventId())
                .like(StringUtils.hasText(reqVO.getFileName()), TriggerUploadFileDO::getFileName, reqVO.getFileName())
                .eq(StringUtils.hasText(reqVO.getFileType()), TriggerUploadFileDO::getFileType, reqVO.getFileType())
                .in(!CollectionUtils.isEmpty(reqVO.getUploadStatus()), TriggerUploadFileDO::getUploadStatus, reqVO.getUploadStatus())
                .like(StringUtils.hasText(reqVO.getDataType()), TriggerUploadFileDO::getFileName, reqVO.getDataType())
                .orderByDesc(TriggerUploadFileDO::getId);
        Page<TriggerUploadFileDO> page = triggerUploadFileMapper.selectPage(new Page<>(reqVO.getPageNo(), reqVO.getPageSize()), query);
        enrichFileDataTypes(page.getRecords());
        enrichDownloadUrls(page.getRecords());
        return new PageResult<>(page.getRecords(), page.getTotal());
    }

    /**
     * 根据 filePath 计算并填充 dataType（去掉压缩后缀后的扩展名，如 xxx.log.zst → log）。
     */
    private void enrichFileDataTypes(List<TriggerUploadFileDO> files) {
        if (CollectionUtils.isEmpty(files)) {
            return;
        }
        for (TriggerUploadFileDO file : files) {
            file.setDataType(dataType(file.getFilePath()));
        }
    }

    /**
     * 为已上传到 BOS 的文件填充预签名下载地址，过期时间 -1 长期有效；
     * 单个文件生成失败仅记日志跳过，不影响整页返回。
     */
    private void enrichDownloadUrls(List<TriggerUploadFileDO> files) {
        BosClient bosClient = bosUtil.getClient();
        if (bosClient == null) {
            return;
        }
        for (TriggerUploadFileDO file : files) {
            if (!StringUtils.hasText(file.getOssBucket()) || !StringUtils.hasText(file.getOssKey())) {
                continue;
            }
            try {
                file.setDownloadUrl(bosClient.generatePresignedUrl(
                        file.getOssBucket(), file.getOssKey(), DOWNLOAD_URL_EXPIRATION_SECONDS).toString());
            } catch (Exception e) {
                log.warn("enrichDownloadUrls,生成预签名URL失败,taskId={},filePath={},Exception={}",
                        file.getTaskId(), file.getFilePath(), e.getMessage(), e);
            }
        }
    }

    @Transactional(rollbackFor = Exception.class)
    public TriggerUploadFileDO updateSingleUploadStatus(TriggerUploadSingleStatusReqVO reqVO) {
        return withUploadTaskStatusLock(reqVO.getTaskId(), () -> {
            TriggerUploadFileDO file = triggerUploadFileMapper.selectOne(Wrappers.<TriggerUploadFileDO>lambdaQuery()
                    .eq(TriggerUploadFileDO::getTaskId, reqVO.getTaskId())
                    .eq(TriggerUploadFileDO::getFilePath, reqVO.getFilePath()));
            if (file == null) {
                throw new IllegalArgumentException("upload file not found: taskId=" + reqVO.getTaskId() + ", filePath=" + reqVO.getFilePath());
            }
            file.setOssBucket(resolveOssBucket(reqVO));
            file.setOssKey(reqVO.getOssKey());
            file.setEtag(reqVO.getEtag());
            file.setFileSize(reqVO.getFileSize());
            file.setUploadStatus("success".equals(reqVO.getStatus()) ? TriggerFileStatus.COMPLETED : TriggerFileStatus.FAILED);
            file.setErrorMessage(reqVO.getErrorMessage());
            file.setCompletedTime(reqVO.getCompletedTime() == null ? now() : toLocalDateTime(reqVO.getCompletedTime()));
            triggerUploadFileMapper.updateById(file);
            refreshTaskCounters(reqVO.getTaskId());
            TriggerUploadTaskDO task = requireUploadTask(reqVO.getTaskId());
            triggerEventHistoryService.uploadFileStatus(task, file);
            // 联动更新：同 filePath 的其他事件 task 文件记录（引用事件场景）
            syncFileStatusToRelatedTasks(file, task.getEventId());
            completeTaskIfAllFilesFinished(reqVO.getTaskId());
            return file;
        });
    }

    @Transactional(rollbackFor = Exception.class)
    public TriggerUploadTaskDO updateAllUploadStatus(TriggerUploadAllStatusReqVO reqVO) {
        return withUploadTaskStatusLock(reqVO.getTaskId(), () -> {
            TriggerUploadTaskDO task = requireUploadTask(reqVO.getTaskId());
            // 兜底更新文件状态：对仍未收到单文件状态上报的文件，根据全量上报结果补充状态
            applyFileStatusFallback(task.getTaskId(), task.getEventId(), reqVO.getFailedFiles(), TriggerFileStatus.FAILED);
            applyFileStatusFallback(task.getTaskId(), task.getEventId(), reqVO.getSuccessFiles(), TriggerFileStatus.COMPLETED);
            refreshTaskCounters(task.getTaskId());
            // 联动更新：将本 task 已终态的文件同步到其他 task 中同 filePath 的记录
            syncAllFileStatusToRelatedTasks(task);
            // 不信任消息的 allUploaded 标志，以 DB 中所有文件记录是否全部到终态为准判定任务完成
            completeTaskIfAllFilesFinished(task.getTaskId());
            return requireUploadTask(reqVO.getTaskId());
        });
    }

    @Transactional(rollbackFor = Exception.class)
    public TriggerUploadTaskDO aggregateUploadTaskStatus(String taskId) {
        return withUploadTaskStatusLock(taskId, () -> repairUploadTaskStatus(taskId));
    }

    @Transactional(rollbackFor = Exception.class)
    public int compensateUploadedFilesFromBos(String taskId) {
        return withUploadTaskStatusLock(taskId, () -> {
            TriggerUploadTaskDO task = requireUploadTask(taskId);
            if (TriggerTaskStatus.MERGED.equals(task.getTaskStatus())) {
                return 0;
            }
            TriggerEventDO event = getTriggerEvent(task.getEventId());
            String bucket = bosProperties.getTriggerBucketName();
            String uploadPrefix = resolveUploadPrefix(task, event);
            List<TriggerUploadFileDO> files = listBosCompensableFiles(taskId);
            if (CollectionUtils.isEmpty(files)) {
                return 0;
            }
            int compensated = 0;
            for (TriggerUploadFileDO file : files) {
                String objectKey = resolveUploadObjectKey(uploadPrefix, file);
                if (!StringUtils.hasText(objectKey)) {
                    continue;
                }
                BosObjectSummary object = findBosObject(bucket, objectKey);
                if (object == null) {
                    continue;
                }
                file.setOssBucket(bucket);
                file.setOssKey(objectKey);
                file.setEtag(object.getETag());
                if (object.getSize() > 0 || file.getFileSize() == null) {
                    file.setFileSize(object.getSize());
                }
                file.setUploadStatus(TriggerFileStatus.COMPLETED);
                file.setErrorMessage(null);
                file.setCompletedTime(object.getLastModified() == null ? now() : LocalDateTime.ofInstant(object.getLastModified().toInstant(), ZoneId.systemDefault()));
                file.setDataLakeSent(false);
                triggerUploadFileMapper.updateById(file);
                triggerEventHistoryService.uploadFileStatus(task, file);
                compensated++;
                log.info("compensateUploadedFilesFromBos,反查 BOS 命中文件并补齐状态,eventId={},taskId={},filePath={},ossKey={}",
                        task.getEventId(), task.getTaskId(), file.getFilePath(), objectKey);
            }
            if (compensated <= 0) {
                return 0;
            }
            refreshTaskCounters(taskId);
            syncAllFileStatusToRelatedTasks(task);
            completeTaskIfAllFilesFinished(taskId);
            return compensated;
        });
    }

    public int compensateUploadTasks() {
        List<TriggerEventDO> events = triggerEventMapper.selectList(Wrappers.<TriggerEventDO>lambdaQuery()
                .and(wrapper -> wrapper.isNull(TriggerEventDO::getUploadTaskCreated)
                        .or()
                        .eq(TriggerEventDO::getUploadTaskCreated, false))
                .ne(TriggerEventDO::getDeleted, true)
                .notIn(TriggerEventDO::getEventStatus,
                        TriggerEventStatus.REJECTED_UPLOAD,
                        TriggerEventStatus.COMPLETED,
                        TriggerEventStatus.MERGED,
                        TriggerEventStatus.FAILED)
                .orderByAsc(TriggerEventDO::getCreateTime)
                .last("limit 100"));
        int success = 0;
        for (TriggerEventDO event : events) {
            if (CollectionUtils.isEmpty(event.getFileListJson())) {
                continue;
            }
            try {
                TriggerUploadTaskDO task = createUploadTask(event.getEventId(), new TriggerUploadTaskReqVO());
                if (task != null) {
                    success++;
                }
            } catch (Exception e) {
                log.warn("compensateUploadTasks,补偿创建上传任务失败,eventId={},Exception={}", event.getEventId(), e.getMessage(), e);
            }
        }
        return success;
    }

    public TriggerUploadTaskDO refreshToken(String taskId) {
        TriggerUploadTaskDO task = requireUploadTask(taskId);
        if (isFinalTaskStatus(task.getTaskStatus())) {
            return task;
        }
        String uploadPrefix = resolveUploadPrefix(task, null);
        BosCredentialsVO credentials = requestTriggerStsCredentials(uploadPrefix);
        task.setStsMetaJson(buildStsMeta(credentials, uploadPrefix));
        task.setTaskStatus(TriggerTaskStatus.AUTHORIZED);
        task.setUpdater(operatorResolver.currentOperatorName());
        triggerUploadTaskMapper.updateById(task);
        publishTokenRefresh(task, credentials);
        return task;
    }

    public List<TriggerUploadTaskDO> refreshTokens(String taskIds) {
        if (!StringUtils.hasText(taskIds)) {
            throw new IllegalArgumentException("taskIds 不能为空");
        }
        return Arrays.stream(taskIds.split(","))
                .map(String::trim)
                .filter(StringUtils::hasText)
                .distinct()
                .map(this::refreshToken)
                .toList();
    }

    /**
     * 按事件维度批量重新上传：对每个事件调用 resendUploadAuth 逻辑（重新下发待上传文件列表）。
     */
    public List<TriggerUploadTaskDO> refreshTokensByEventIds(String eventIds, TriggerUploadTaskReqVO reqVO) {
        if (!StringUtils.hasText(eventIds)) {
            throw new IllegalArgumentException("eventIds 不能为空");
        }
        List<TriggerUploadTaskDO> refreshed = new ArrayList<>();
        Arrays.stream(eventIds.split(","))
                .map(String::trim)
                .filter(StringUtils::hasText)
                .distinct()
                .forEach(eventId -> {
                    try {
                        refreshed.add(resendUploadAuth(eventId, reqVO));
                    } catch (Exception e) {
                        log.warn("refreshTokensByEventIds,事件重新上传失败,eventId={},Exception={}", eventId, e.getMessage(), e);
                    }
                });
        return refreshed;
    }

    private <T> T withUploadTaskStatusLock(String taskId, Supplier<T> operation) {
        return withUploadLock(TriggerRedisKeyConstants.UPLOAD_TASK_STATUS_LOCK + taskId,
                6, TimeUnit.SECONDS, operation);
    }

    private <T> T withUploadTaskCreateLock(String eventId, Supplier<T> operation) {
        return withUploadLock(TriggerRedisKeyConstants.UPLOAD_TASK_CREATE_LOCK + eventId,
                6, 30, TimeUnit.SECONDS, operation);
    }

    private <T> T withUploadLock(String lockKey, long waitTime, long leaseTime, TimeUnit unit, Supplier<T> operation) {
        if (!StringUtils.hasText(lockKey)) {
            return operation.get();
        }
        RLock lock = redissonClient.getLock(lockKey);
        boolean locked = tryLock(lock, lockKey, waitTime, leaseTime, unit);
        if (!locked) {
            throw new IllegalStateException("lock acquisition failed: " + lockKey);
        }
        boolean unlockRegistered = false;
        try {
            if (TransactionSynchronizationManager.isSynchronizationActive()) {
                TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                    @Override
                    public void afterCompletion(int status) {
                        unlock(lock);
                    }
                });
                unlockRegistered = true;
            }
            return operation.get();
        } finally {
            if (!unlockRegistered) {
                unlock(lock);
            }
        }
    }

    private <T> T withUploadLock(String lockKey, long waitTime, TimeUnit unit, Supplier<T> operation) {
        return withUploadLock(lockKey, waitTime, -1, unit, operation);
    }

    private void insertMissingUploadFiles(TriggerUploadTaskDO task, List<Map<String, Object>> files) {
        if (CollectionUtils.isEmpty(files)) {
            return;
        }
        Set<String> seenFilePathes = new HashSet<>();
        for (Map<String, Object> source : files) {
            String filePath = Objects.toString(source.get("file_path"), null);
            if (!StringUtils.hasText(filePath) || !seenFilePathes.add(filePath)) {
                continue;
            }
            Long count = triggerUploadFileMapper.selectCount(Wrappers.<TriggerUploadFileDO>lambdaQuery()
                    .eq(TriggerUploadFileDO::getTaskId, task.getTaskId())
                    .eq(TriggerUploadFileDO::getFilePath, filePath));
            if (count != null && count > 0) {
                continue;
            }
            TriggerUploadFileDO file = TriggerUploadFileDO.builder()
                    .taskId(task.getTaskId())
                    .eventId(task.getEventId())
                    .filePath(filePath)
                    .fileName(fileName(filePath))
                    .fileSize(toLong(source.get("file_size")))
                    .fileType(Objects.toString(source.get("file_type"), null))
                    .uploadStatus(TriggerFileStatus.PENDING)
                    .build();
            try {
                triggerUploadFileMapper.insert(file);
            } catch (DataIntegrityViolationException e) {
                // 并发场景下 selectCount 检查与 insert 之间存在窗口，唯一约束冲突说明文件已插入，跳过
                log.warn("insertMissingUploadFiles,文件记录已存在跳过插入,taskId={},filePath={}", task.getTaskId(), filePath);
            }
        }
    }

    /**
     * 落库被规则引擎跳过的文件。
     * <p>
     * 这些文件不下发给车端，直接以 SKIPPED 状态记录并写入跳过原因，
     * 便于在任务文件列表中追溯；后续聚合不计入成功/失败，也不参与重传。
     */
    private void insertSkippedUploadFiles(TriggerUploadTaskDO task, List<Map<String, Object>> files) {
        if (CollectionUtils.isEmpty(files)) {
            return;
        }
        for (Map<String, Object> source : files) {
            String filePath = Objects.toString(source.get("file_path"), null);
            if (!StringUtils.hasText(filePath)) {
                continue;
            }
            Long count = triggerUploadFileMapper.selectCount(Wrappers.<TriggerUploadFileDO>lambdaQuery()
                    .eq(TriggerUploadFileDO::getTaskId, task.getTaskId())
                    .eq(TriggerUploadFileDO::getFilePath, filePath));
            if (count != null && count > 0) {
                continue;
            }
            TriggerUploadFileDO file = TriggerUploadFileDO.builder()
                    .taskId(task.getTaskId())
                    .eventId(task.getEventId())
                    .filePath(filePath)
                    .fileName(fileName(filePath))
                    .fileSize(toLong(source.get("file_size")))
                    .fileType(Objects.toString(source.get("file_type"), null))
                    .uploadStatus(TriggerFileStatus.SKIPPED)
                    .errorMessage(buildSkippedErrorMessage(source))
                    .completedTime(now())
                    .build();
            triggerUploadFileMapper.insert(file);
        }
    }

    private List<TriggerUploadFileDO> listBosCompensableFiles(String taskId) {
        return triggerUploadFileMapper.selectList(Wrappers.<TriggerUploadFileDO>lambdaQuery()
                .eq(TriggerUploadFileDO::getTaskId, taskId)
                .eq(TriggerUploadFileDO::getUploadStatus, TriggerFileStatus.PENDING)
                .orderByAsc(TriggerUploadFileDO::getId));
    }

    private String resolveUploadObjectKey(String uploadPrefix, TriggerUploadFileDO file) {
        if (file == null) {
            return null;
        }
        if (StringUtils.hasText(file.getOssKey())) {
            return file.getOssKey();
        }
        if (!StringUtils.hasText(file.getFilePath())) {
            return null;
        }
        String prefix = defaultString(uploadPrefix, "");
        return prefix + fileName(file.getFilePath());
    }

    private BosObjectSummary findBosObject(String bucket, String objectKey) {
        try {
            ListObjectsRequest request = new ListObjectsRequest(bucket);
            request.setPrefix(objectKey);
            request.setMaxKeys(1);
            ListObjectsResponse response = bosUtil.getClient().listObjects(request);
            if (CollectionUtils.isEmpty(response.getContents())) {
                return null;
            }
            BosObjectSummary object = response.getContents().get(0);
            return Objects.equals(objectKey, object.getKey()) ? object : null;
        } catch (RuntimeException e) {
            log.warn("findBosObject,查询 BOS 对象失败,bucket={},objectKey={},Exception={}",
                    bucket, objectKey, e.getMessage(), e);
            return null;
        }
    }

    /**
     * 跳过原因：从文件标注的 _skip_reason 读取具体原因，并附加 topics 信息便于追溯。
     */
    private String buildSkippedErrorMessage(Map<String, Object> source) {
        String reason = Objects.toString(source.get(SKIP_REASON_KEY), "unknown");
        Object topics = source.get("topics");
        if (topics instanceof List<?> topicList && !topicList.isEmpty()) {
            reason += ", topics: " + String.join(", ", topicList.stream().map(String::valueOf).toList());
        }
        return reason;
    }

    private void markUploadTaskCreated(TriggerEventDO event, boolean uploadTaskCreated) {
        if (event == null || Objects.equals(event.getUploadTaskCreated(), uploadTaskCreated)) {
            return;
        }
        event.setUploadTaskCreated(uploadTaskCreated);
        triggerEventMapper.updateById(event);
    }

    private LambdaQueryWrapper<TriggerUploadTaskDO> buildUploadTaskQuery(TriggerUploadTaskPageReqVO reqVO) {
        LambdaQueryWrapper<TriggerUploadTaskDO> query = Wrappers.lambdaQuery();
        query.eq(StringUtils.hasText(reqVO.getTaskId()), TriggerUploadTaskDO::getTaskId, reqVO.getTaskId())
                .eq(StringUtils.hasText(reqVO.getEventId()), TriggerUploadTaskDO::getEventId, reqVO.getEventId())
                .eq(StringUtils.hasText(reqVO.getVehicleId()), TriggerUploadTaskDO::getVehicleId, reqVO.getVehicleId())
                .in(!CollectionUtils.isEmpty(reqVO.getTaskStatus()), TriggerUploadTaskDO::getTaskStatus, reqVO.getTaskStatus())
                .ge(reqVO.getCreateTimeStart() != null, TriggerUploadTaskDO::getCreateTime, reqVO.getCreateTimeStart())
                .le(reqVO.getCreateTimeEnd() != null, TriggerUploadTaskDO::getCreateTime, reqVO.getCreateTimeEnd())
                .ne(TriggerUploadTaskDO::getDeleted, true)
                .orderByDesc(TriggerUploadTaskDO::getCreateTime)
                .orderByDesc(TriggerUploadTaskDO::getId);
        return query;
    }

    private boolean uploadTaskProjectMatched(TriggerUploadTaskDO task, String projectLevel) {
        String uploadPrefix = Objects.toString(task.getStsMetaJson() == null ? null : task.getStsMetaJson().get("upload_prefix"), null);
        if (!StringUtils.hasText(uploadPrefix)) {
            return false;
        }
        String normalizedProjectLevel = projectLevel.trim();
        return uploadPrefix.contains("/" + normalizedProjectLevel + "/")
                || uploadPrefix.startsWith(normalizedProjectLevel + "/");
    }

    /**
     * 一个事件可能因「重新上传」存在多个任务，必须按主键倒序取最新那条，
     * 否则车端 ACK 与状态回写会关联到已被取代的旧任务。
     */
    public TriggerUploadTaskDO findUploadTaskByEventId(String eventId) {
        return triggerUploadTaskMapper.selectOne(Wrappers.<TriggerUploadTaskDO>lambdaQuery()
                .eq(TriggerUploadTaskDO::getEventId, eventId)
                .ne(TriggerUploadTaskDO::getDeleted, true)
                .orderByDesc(TriggerUploadTaskDO::getId)
                .last("limit 1"));
    }

    /**
     * 当前任务是否为所属事件的最新任务。
     * <p>
     * 「重新上传」会为同一事件新建任务且旧任务保留原状态，旧任务仍会被定时聚合扣到。
     * 事件状态只能由最新任务回写，否则新旧任务会反复翻转事件状态。
     */
    private boolean isLatestTaskOfEvent(TriggerUploadTaskDO task) {
        TriggerUploadTaskDO latest = findUploadTaskByEventId(task.getEventId());
        return latest == null || Objects.equals(latest.getTaskId(), task.getTaskId());
    }

    /**
     * 查事件名下所有上传任务的 taskId（含已被重传取代的历史任务）。
     * <p>
     * 用于跨 task 文件状态联动时排除同事件的其他任务。
     */
    private List<String> listTaskIdsOfEvent(String eventId) {
        return triggerUploadTaskMapper.selectObjs(Wrappers.<TriggerUploadTaskDO>lambdaQuery()
                        .select(TriggerUploadTaskDO::getTaskId)
                        .eq(TriggerUploadTaskDO::getEventId, eventId))
                .stream()
                .map(Object::toString)
                .toList();
    }

    private UploadDecision decideUpload(TriggerEventDO event, TriggerUploadTaskReqVO reqVO) {
        if (CollectionUtils.isEmpty(event.getFileListJson())) {
            return UploadDecision.rejected();
        }
        List<Map<String, Object>> files = event.getFileListJson();
        List<Map<String, Object>> skippedFiles = new ArrayList<>();
        UploadRuleEnginePolicyService.QuotaCheck quotaCheck = null;
        // 上传规则引擎：读事件上报时合成的策略快照而非重新匹配，保证同一事件前后判定一致
        UploadRuleEffectivePolicyVO rulePolicy = event.getUploadRulePolicy();
        if (rulePolicy != null) {
            if (!rulePolicy.allowsUploadFile()) {
                return UploadDecision.rejected("上传规则禁止上传");
            }
            files = retainFilesBySensors(files, rulePolicy.getSensors(), "sensors", event.getEventId(), skippedFiles);
            if (files.isEmpty()) {
                return UploadDecision.rejected("所有文件不在允许的数据源范围内");
            }
            files = filterByTopicBlacklist(files, rulePolicy.getTopicBlacklist(), event.getEventId(), skippedFiles);
            if (files.isEmpty()) {
                return UploadDecision.rejected("所有文件被 topic 黑名单过滤");
            }
            quotaCheck = checkUploadQuota(event, rulePolicy, files);
            if (UploadRuleLimitAction.REJECT == quotaCheck.action()) {
                return UploadDecision.rejected(quotaCheck.reason());
            }
            if (UploadRuleLimitAction.DEGRADE == quotaCheck.action()) {
                // 超限降级：只保留必要数据源文件，被砍掉的同样以 SKIPPED 落库可追溯
                files = retainFilesBySensors(files, uploadRuleEnginePolicyService.necessarySensors(), "quota_degrade",
                        event.getEventId(), skippedFiles);
                if (files.isEmpty()) {
                    return UploadDecision.rejected("配额超限降级后无符合条件的文件");
                }
            }
        }
        Map<String, Object> strategy = defaultUploadStrategy(reqVO.getUploadStrategy());
        String uploadPriority = defaultString(reqVO.getUploadPriority(), defaultString(event.getPriority(), "high"));
        return UploadDecision.allowed(uploadPriority, strategy, files, skippedFiles, quotaCheck);
    }

    /**
     * 上传规则引擎的配额判定：以白名单过滤后真正拟回传的文件总量作为判定输入，
     * 判定结果随决策一并带回，供任务创建成功后累加已用额度。
     */
    private UploadRuleEnginePolicyService.QuotaCheck checkUploadQuota(TriggerEventDO event, UploadRuleEffectivePolicyVO rulePolicy,
                                                                     List<Map<String, Object>> files) {
        return uploadRuleEnginePolicyService.checkQuota(rulePolicy, event.getTriggerId(),
                event.getTriggerTime(), sumFileSize(files));
    }

    /**
     * 按 topic 黑名单过滤文件：文件的 topics 字段中任一 topic 命中黑名单即跳过。
     *
     * @param topicBlacklist 逗号分隔的 topic 黑名单，为空时不过滤
     */
    private List<Map<String, Object>> filterByTopicBlacklist(List<Map<String, Object>> files, String topicBlacklist,
                                                              String eventId,
                                                              List<Map<String, Object>> skippedFiles) {
        if (!StringUtils.hasText(topicBlacklist)) {
            return files;
        }
        Set<String> blacklist = Arrays.stream(topicBlacklist.split(","))
                .map(String::trim)
                .filter(StringUtils::hasText)
                .collect(java.util.stream.Collectors.toSet());
        if (blacklist.isEmpty()) {
            return files;
        }
        List<Map<String, Object>> retained = new ArrayList<>();
        int filteredCount = 0;
        for (Map<String, Object> file : files) {
            Object topicsObj = file.get("topics");
            boolean hit = false;
            if (topicsObj instanceof List<?> topicList) {
                for (Object t : topicList) {
                    if (blacklist.contains(Objects.toString(t, null))) {
                        hit = true;
                        break;
                    }
                }
            }
            if (hit) {
                filteredCount++;
                file.put(SKIP_REASON_KEY, "topic 黑名单过滤");
                skippedFiles.add(file);
            } else {
                retained.add(file);
            }
        }
        if (filteredCount > 0) {
            log.info("decideUpload,按topic黑名单过滤文件,eventId={},totalFiles={},filteredFiles={},blacklist={}",
                    eventId, files.size(), filteredCount, blacklist);
        }
        return retained;
    }

    /**
     * 按允许的数据源名单保留待上传文件，命不中名单的文件收集到 skippedFiles 以 SKIPPED 落库追溯。
     * <p>
     * 传感器过滤仅针对 ebag 类型文件（扩展名为 {@code .ebag} 的传感器数据文件）；
     * 非 ebag 文件（如 {@code .log}、{@code .json} 等日志/辅助文件）不参与传感器过滤，直接保留。
     * <p>
     * ebag 文件的数据源分三类，按文件名判定归属：
     * <ul>
     *     <li>{@code lidar}：文件名含 "lidar"</li>
     *     <li>含 "camera" 的传感器名（如 front_camera）：文件名含该传感器名</li>
     *     <li>{@code vehicle_body}：不含 lidar 也不含 camera 的其余 ebag 文件</li>
     * </ul>
     *
     * @param scene 判定场景，仅用于日志区分数据源白名单与超限降级
     */
    private List<Map<String, Object>> retainFilesBySensors(List<Map<String, Object>> files, List<String> sensors,
                                                           String scene, String eventId,
                                                           List<Map<String, Object>> skippedFiles) {
        if (CollectionUtils.isEmpty(sensors)) {
            return files;
        }
        Set<String> allowedSensors = new HashSet<>(sensors);
        List<Map<String, Object>> retained = new ArrayList<>();
        int filteredCount = 0;
        for (Map<String, Object> file : files) {
            String filePath = Objects.toString(file.get("file_path"), "");
            // 非 ebag 文件（如 .log、.json 等）不参与传感器过滤，直接保留
            if (!"ebag".equals(dataType(filePath))) {
                retained.add(file);
                continue;
            }
            String name = fileName(filePath).toLowerCase(Locale.ROOT);
            boolean keep;
            if (name.contains("lidar")) {
                keep = allowedSensors.contains("lidar");
            } else if (name.contains("camera")) {
                keep = sensors.stream().anyMatch(s -> s.contains("camera") && name.contains(s));
            } else {
                keep = allowedSensors.contains("vehicle_body");
            }
            if (keep) {
                retained.add(file);
            } else {
                filteredCount++;
                String skipReason = "quota_degrade".equals(scene) ? "配额超限降级" : "数据源白名单过滤";
                file.put(SKIP_REASON_KEY, skipReason);
                skippedFiles.add(file);
            }
        }
        if (filteredCount > 0) {
            log.info("decideUpload,按上传规则引擎数据源名单过滤文件,scene={},eventId={},totalFiles={},filteredFiles={},sensors={}",
                    scene, eventId, files.size(), filteredCount, allowedSensors);
        }
        return retained;
    }

    /**
     * 待回传文件的总大小（字节），车端未上报 file_size 的文件按 0 计。
     */
    private long sumFileSize(List<Map<String, Object>> files) {
        if (CollectionUtils.isEmpty(files)) {
            return 0L;
        }
        return files.stream()
                .map(file -> toLong(file.get("file_size")))
                .filter(Objects::nonNull)
                .mapToLong(Long::longValue)
                .sum();
    }


    private TriggerDefDO selectTriggerDef(String triggerId) {
        return triggerDefMapper.selectOne(Wrappers.<TriggerDefDO>lambdaQuery()
                .eq(TriggerDefDO::getTriggerId, triggerId)
                .ne(TriggerDefDO::getDeleted, true)
                .last("limit 1"));
    }


    /**
     * 全量上报兜底：对仍处于非终态的文件，根据全量上报结果更新状态。
     * 已到终态的文件（COMPLETED、FAILED、SKIPPED）不会被覆盖。
     */
    private void applyFileStatusFallback(String taskId, String eventId, List<String> filePaths, TriggerFileStatus status) {
        if (CollectionUtils.isEmpty(filePaths)) {
            return;
        }
        for (String filePath : filePaths) {
            if (!StringUtils.hasText(filePath)) {
                continue;
            }
            TriggerUploadFileDO file = triggerUploadFileMapper.selectOne(Wrappers.<TriggerUploadFileDO>lambdaQuery()
                    .eq(TriggerUploadFileDO::getTaskId, taskId)
                    .eq(TriggerUploadFileDO::getFilePath, filePath));
            if (file == null) {
                log.warn("applyFileStatusFallback,忽略未知上传文件,taskId={},eventId={},filePath={},status={}",
                        taskId, eventId, filePath, status);
            } else if (!isTerminalFileStatus(file.getUploadStatus())) {
                // 只更新非终态的文件（PENDING），不覆盖已到终态的（COMPLETED、FAILED、SKIPPED）
                file.setUploadStatus(status);
                file.setCompletedTime(now());
                triggerUploadFileMapper.updateById(file);
                if (TriggerFileStatus.COMPLETED.equals(status) && !StringUtils.hasText(file.getOssKey())) {
                    // 全量上报被先于单文件回执处理（Kafka 消息顺序不保证），oss_key 只能等回执补齐
                    log.warn("applyFileStatusFallback,兜底置为完成但 oss_key 暂缺,taskId={},eventId={},filePath={}", taskId, eventId, filePath);
                }
            }
        }
    }

    private boolean isTerminalFileStatus(TriggerFileStatus status) {
        return TriggerFileStatus.COMPLETED.equals(status)
                || TriggerFileStatus.FAILED.equals(status)
                || TriggerFileStatus.SKIPPED.equals(status);
    }

    private boolean isFinalTaskStatus(TriggerTaskStatus status) {
        return TriggerTaskStatus.COMPLETED.equals(status)
                || TriggerTaskStatus.MERGED.equals(status)
                || TriggerTaskStatus.FAILED.equals(status);
    }

    private void refreshTaskCounters(String taskId) {
        TriggerUploadTaskDO task = requireUploadTask(taskId);
        List<TriggerUploadFileDO> files = triggerUploadFileMapper.selectList(Wrappers.<TriggerUploadFileDO>lambdaQuery()
                .eq(TriggerUploadFileDO::getTaskId, taskId));
        FileCounters counters = countFileCounters(files);
        int completed = counters.completed, failed = counters.failed, terminal = counters.terminal;
        TriggerUploadTaskDO update = new TriggerUploadTaskDO();
        update.setTotalFiles(files.size());
        update.setCompletedFiles(completed);
        update.setFailedFiles(failed);
        update.setUpdater(operatorResolver.currentOperatorName());
        if (!CollectionUtils.isEmpty(files)
                && terminal == files.size()
                && !isFinalTaskStatus(task.getTaskStatus())
                && !TriggerTaskStatus.EXPIRED.equals(task.getTaskStatus())) {
            // 全部 SKIPPED（跳过上传）：不改变任务状态，事件保持 REJECTED_UPLOAD
            if (completed == 0 && failed == 0) {
                triggerUploadTaskMapper.update(update, Wrappers.<TriggerUploadTaskDO>lambdaUpdate()
                        .eq(TriggerUploadTaskDO::getId, task.getId())
                        .notIn(TriggerUploadTaskDO::getTaskStatus, TriggerTaskStatus.COMPLETED, TriggerTaskStatus.FAILED));
                return;
            }
            // 失败优先：存在失败文件时任务即 FAILED，EXPIRED 任务也允许修正为 FAILED
            update.setTaskStatus(failed > 0 ? TriggerTaskStatus.FAILED : TriggerTaskStatus.COMPLETED);
            update.setCompletedAt(now());
            triggerUploadTaskMapper.update(update, Wrappers.<TriggerUploadTaskDO>lambdaUpdate()
                    .eq(TriggerUploadTaskDO::getId, task.getId())
                    .in(TriggerUploadTaskDO::getTaskStatus, failed > 0
                            ? List.of(TriggerTaskStatus.PENDING,
                                    TriggerTaskStatus.AUTHORIZED,
                                    TriggerTaskStatus.UPLOADING,
                                    TriggerTaskStatus.EXPIRED)
                            : List.of(TriggerTaskStatus.PENDING,
                                    TriggerTaskStatus.AUTHORIZED,
                                    TriggerTaskStatus.UPLOADING)));
            return;
        }
        // 失败优先：任一文件失败，任务立即 FAILED，不等待其余文件到终态
        if (failed > 0 && !isFinalTaskStatus(task.getTaskStatus())) {
            update.setTaskStatus(TriggerTaskStatus.FAILED);
            update.setCompletedAt(now());
            triggerUploadTaskMapper.update(update, Wrappers.<TriggerUploadTaskDO>lambdaUpdate()
                    .eq(TriggerUploadTaskDO::getId, task.getId())
                    .in(TriggerUploadTaskDO::getTaskStatus,
                            TriggerTaskStatus.PENDING,
                            TriggerTaskStatus.AUTHORIZED,
                            TriggerTaskStatus.UPLOADING,
                            TriggerTaskStatus.EXPIRED));
            return;
        }
        // 有文件完成但未全部终态：更新计数器
        if (completed > 0 && !isFinalTaskStatus(task.getTaskStatus()) && !TriggerTaskStatus.EXPIRED.equals(task.getTaskStatus())) {
            update.setTaskStatus(TriggerTaskStatus.UPLOADING);
            triggerUploadTaskMapper.update(update, Wrappers.<TriggerUploadTaskDO>lambdaUpdate()
                    .eq(TriggerUploadTaskDO::getId, task.getId())
                    .in(TriggerUploadTaskDO::getTaskStatus,
                            TriggerTaskStatus.PENDING,
                            TriggerTaskStatus.AUTHORIZED,
                            TriggerTaskStatus.UPLOADING));
            return;
        }
        triggerUploadTaskMapper.update(update, Wrappers.<TriggerUploadTaskDO>lambdaUpdate()
                .eq(TriggerUploadTaskDO::getId, task.getId())
                .notIn(TriggerUploadTaskDO::getTaskStatus, TriggerTaskStatus.COMPLETED, TriggerTaskStatus.FAILED));
    }

    /**
     * 以文件表当前状态为准强制修正任务和事件状态。
     * 用于定时补偿：终态任务也允许被修正，例如 FAILED/EXPIRED 后文件重试全成功，应修回 COMPLETED。
     */
    private TriggerUploadTaskDO repairUploadTaskStatus(String taskId) {
        TriggerUploadTaskDO task = requireUploadTask(taskId);
        List<TriggerUploadFileDO> files = triggerUploadFileMapper.selectList(Wrappers.<TriggerUploadFileDO>lambdaQuery()
                .eq(TriggerUploadFileDO::getTaskId, taskId));
        if (CollectionUtils.isEmpty(files)) {
            return task;
        }
        // 已合并任务不受文件表修正影响，防止被聚合逻辑打回 COMPLETED/FAILED
        if (TriggerTaskStatus.MERGED.equals(task.getTaskStatus())) {
            return task;
        }

        FileCounters counters = countFileCounters(files);
        int completed = counters.completed, failed = counters.failed, terminal = counters.terminal;

        TriggerTaskStatus targetStatus = task.getTaskStatus();
        boolean allTerminal = terminal == files.size();
        if (allTerminal) {
            if (completed == 0 && failed == 0) {
                // 全部 SKIPPED（跳过上传）：任务保持 PENDING 不变，事件应为 REJECTED_UPLOAD
                updateEventStatusIfNeeded(task, TriggerEventStatus.REJECTED_UPLOAD);
            } else {
                targetStatus = failed > 0 ? TriggerTaskStatus.FAILED : TriggerTaskStatus.COMPLETED;
            }
        } else if (failed > 0) {
            // 失败优先：任一文件失败，任务即 FAILED，不等待其余文件到终态；EXPIRED 任务同样允许修正
            targetStatus = TriggerTaskStatus.FAILED;
        } else if (completed > 0
                && !isFinalTaskStatus(task.getTaskStatus())
                && !TriggerTaskStatus.EXPIRED.equals(task.getTaskStatus())) {
            // 只允许往终态修正：EXPIRED/FAILED 不能因部分文件完成被回退成 UPLOADING，
            // 否则会与 markExpiredTasks 定时任务互相翻转。过期任务恢复上传只走
            // 车端 upload/auth ack（{@link #handleUploadAuthAck}）或 refreshToken 两个入口。
            targetStatus = TriggerTaskStatus.UPLOADING;
        }

        boolean statusChanged = !Objects.equals(task.getTaskStatus(), targetStatus);
        boolean countersChanged = !Objects.equals(task.getTotalFiles(), files.size())
                || !Objects.equals(task.getCompletedFiles(), completed)
                || !Objects.equals(task.getFailedFiles(), failed);
        if (statusChanged || countersChanged) {
            LocalDateTime completedAt = (allTerminal && (completed > 0 || failed > 0)) || TriggerTaskStatus.FAILED.equals(targetStatus) ? now() : null;
            TriggerUploadTaskDO update = new TriggerUploadTaskDO();
            update.setTaskStatus(targetStatus);
            update.setTotalFiles(files.size());
            update.setCompletedFiles(completed);
            update.setFailedFiles(failed);
            update.setCompletedAt(completedAt);
            update.setUpdater(operatorResolver.currentOperatorName());
            // 乐观条件：多节点并行时避免覆盖其他节点刚写入的状态
            int updated = triggerUploadTaskMapper.update(update, Wrappers.<TriggerUploadTaskDO>lambdaUpdate()
                    .eq(TriggerUploadTaskDO::getId, task.getId())
                    .eq(TriggerUploadTaskDO::getTaskStatus, task.getTaskStatus()));
            if (updated <= 0) {
                log.info("repairUploadTaskStatus,任务状态已被其他节点变更,跳过本次修正,eventId={},taskId={},expectStatus={}",
                        task.getEventId(), task.getTaskId(), task.getTaskStatus());
                return task;
            }

            task.setTaskStatus(targetStatus);
            task.setTotalFiles(files.size());
            task.setCompletedFiles(completed);
            task.setFailedFiles(failed);
            task.setCompletedAt(completedAt);
        }

        if (allTerminal && (completed > 0 || failed > 0)) {
            if (statusChanged || countersChanged) {
                triggerEventHistoryService.uploadTaskAggregated(task);
            }
            if (TriggerTaskStatus.COMPLETED.equals(targetStatus)) {
                completeEventAndDataFiles(task);
            } else {
                updateEventStatusIfNeeded(task, TriggerEventStatus.FAILED);
            }
        } else if (TriggerTaskStatus.FAILED.equals(targetStatus)) {
            // 失败优先：文件未全部终态但已有失败，事件同步 FAILED
            updateEventStatusIfNeeded(task, TriggerEventStatus.FAILED);
        } else if (TriggerTaskStatus.EXPIRED.equals(targetStatus)) {
            // 任务超时且无失败文件：事件置超时
            updateEventStatusIfNeeded(task, TriggerEventStatus.TIMEOUT);
        } else if (TriggerTaskStatus.UPLOADING.equals(targetStatus)) {
            updateEventStatusIfNeeded(task, TriggerEventStatus.UPLOADING);
        }
        return task;
    }

    private void completeTaskIfAllFilesFinished(String taskId) {
        TriggerUploadTaskDO task = requireUploadTask(taskId);

        if (isFinalTaskStatus(task.getTaskStatus())) {
            repairUploadTaskStatus(taskId);
            return;
        }

        // 正常流程：检查是否所有文件已到终态
        List<TriggerUploadFileDO> files = triggerUploadFileMapper.selectList(Wrappers.<TriggerUploadFileDO>lambdaQuery()
                .eq(TriggerUploadFileDO::getTaskId, taskId));
        if (CollectionUtils.isEmpty(files) || task.getTotalFiles() == null || files.size() < task.getTotalFiles()) {
            return;
        }
        FileCounters counters = countFileCounters(files);
        int completed = counters.completed, failed = counters.failed, terminal = counters.terminal;
        // 失败优先：任一文件失败任务立即置为 FAILED，不等其余文件上传
        if (failed > 0) {
            TriggerUploadTaskDO update = new TriggerUploadTaskDO();
            update.setTaskStatus(TriggerTaskStatus.FAILED);
            update.setTotalFiles(files.size());
            update.setCompletedFiles(completed);
            update.setFailedFiles(failed);
            update.setCompletedAt(now());
            update.setUpdater(operatorResolver.currentOperatorName());
            int updated = triggerUploadTaskMapper.update(update, Wrappers.<TriggerUploadTaskDO>lambdaUpdate()
                    .eq(TriggerUploadTaskDO::getId, task.getId())
                    .notIn(TriggerUploadTaskDO::getTaskStatus,
                            TriggerTaskStatus.COMPLETED,
                            TriggerTaskStatus.FAILED,
                            TriggerTaskStatus.MERGED));
            if (updated <= 0) {
                log.info("completeTaskIfAllFilesFinished,任务已处于终态,跳过失败聚合,eventId={},taskId={}", task.getEventId(), task.getTaskId());
                return;
            }
            task.setTaskStatus(TriggerTaskStatus.FAILED);
            task.setTotalFiles(files.size());
            task.setCompletedFiles(completed);
            task.setFailedFiles(failed);
            task.setCompletedAt(now());
            triggerEventHistoryService.uploadTaskAggregated(task);
            updateEventStatusIfNeeded(task, TriggerEventStatus.FAILED);
            log.info("completeTaskIfAllFilesFinished,存在失败文件任务立即失败,eventId={},taskId={},failedFiles={},totalFiles={}", task.getEventId(), task.getTaskId(), failed, files.size());
            return;
        }
        // 无失败文件：全部到终态才置完成
        if (terminal < files.size()) {
            return;
        }
        // 全部 SKIPPED（跳过上传）：不聚合为完成，事件保持 REJECTED_UPLOAD
        if (completed == 0) {
            return;
        }
        TriggerUploadTaskDO update = new TriggerUploadTaskDO();
        update.setTaskStatus(TriggerTaskStatus.COMPLETED);
        update.setTotalFiles(files.size());
        update.setCompletedFiles(completed);
        update.setFailedFiles(0);
        update.setCompletedAt(now());
        update.setUpdater(operatorResolver.currentOperatorName());
        int updated = triggerUploadTaskMapper.update(update, Wrappers.<TriggerUploadTaskDO>lambdaUpdate()
                .eq(TriggerUploadTaskDO::getId, task.getId())
                .notIn(TriggerUploadTaskDO::getTaskStatus,
                        TriggerTaskStatus.COMPLETED,
                        TriggerTaskStatus.FAILED,
                        TriggerTaskStatus.MERGED));
        if (updated <= 0) {
            log.info("completeTaskIfAllFilesFinished,任务已被其他线程置为终态,跳过本次聚合,eventId={},taskId={}",
                    task.getEventId(), task.getTaskId());
            return;
        }
        task.setTaskStatus(TriggerTaskStatus.COMPLETED);
        task.setTotalFiles(files.size());
        task.setCompletedFiles(completed);
        task.setFailedFiles(0);
        task.setCompletedAt(now());
        triggerEventHistoryService.uploadTaskAggregated(task);
        completeEventAndDataFiles(task);
    }

    /**
     * 按任务结果回写事件状态。
     * <p>
     * 仅最新任务有权回写：旧任务被重传取代后仍会被定时聚合扣到，
     * 若允许其回写，会与新任务反复翻转事件状态。
     */
    private void updateEventStatusIfNeeded(TriggerUploadTaskDO task, TriggerEventStatus targetStatus) {
        if (!isLatestTaskOfEvent(task)) {
            log.info("updateEventStatusIfNeeded,非最新任务不回写事件状态,eventId={},taskId={},targetStatus={}",
                    task.getEventId(), task.getTaskId(), targetStatus.getCode());
            return;
        }
        TriggerEventDO event = requireTriggerEvent(task.getEventId());
        // 跳过上传（REJECTED_UPLOAD）是规则引擎决策终态，只允许被 COMPLETED/MERGED/FAILED 等终态覆盖，
        // 不允许被 UPLOADING 回退，防止定时补偿与正常链路竞态翻转事件状态
        if (TriggerEventStatus.REJECTED_UPLOAD.equals(event.getEventStatus())
                && !TriggerEventStatus.COMPLETED.equals(targetStatus)
                && !TriggerEventStatus.FAILED.equals(targetStatus)
                && !TriggerEventStatus.MERGED.equals(targetStatus)) {
            log.info("updateEventStatusIfNeeded,跳过上传状态不允许回退为{},eventId={},taskId={}",
                    targetStatus.getCode(), task.getEventId(), task.getTaskId());
            return;
        }
        if (!targetStatus.equals(event.getEventStatus())) {
            event.setEventStatus(targetStatus);
            triggerEventMapper.updateById(event);
            triggerEventHistoryService.eventStatusChanged(event, task);
        }
    }

    /**
     * 标记事件数据合并完成（幂等）。
     * <p>
     * 由合并轮询任务驱动：dm_trigger_data 中已存在该事件的合并记录时调用。
     * 合并完成是事件级终态，不随后续任务状态聚合回退。
     */
    public void markEventMerged(String eventId) {
        TriggerEventDO event = requireTriggerEvent(eventId);
        if (TriggerEventStatus.MERGED.equals(event.getEventStatus())) {
            return;
        }
        TriggerEventStatus previousStatus = event.getEventStatus();
        event.setEventStatus(TriggerEventStatus.MERGED);
        triggerEventMapper.updateById(event);
        triggerEventHistoryService.eventDataMerged(event, previousStatus.getCode());
        log.info("markEventMerged,事件数据合并完成,eventId={},previousStatus={}", eventId, previousStatus);
    }

    /**
     * 查询任务中已完成但尚未入湖的文件。
     */
    private List<TriggerUploadFileDO> selectUnsentDataLakeFiles(String taskId) {
        return triggerUploadFileMapper.selectList(Wrappers.<TriggerUploadFileDO>lambdaQuery()
                .eq(TriggerUploadFileDO::getTaskId, taskId)
                .eq(TriggerUploadFileDO::getUploadStatus, TriggerFileStatus.COMPLETED)
                .and(w -> w.isNull(TriggerUploadFileDO::getDataLakeSent)
                        .or().eq(TriggerUploadFileDO::getDataLakeSent, false)));
    }

    /**
     * 查询任务中所有已完成的文件。
     */
    private List<TriggerUploadFileDO> selectCompletedFiles(String taskId) {
        return triggerUploadFileMapper.selectList(Wrappers.<TriggerUploadFileDO>lambdaQuery()
                .eq(TriggerUploadFileDO::getTaskId, taskId)
                .eq(TriggerUploadFileDO::getUploadStatus, TriggerFileStatus.COMPLETED));
    }

    /**
     * 任务全部文件成功后：回写事件完成状态并触发入湖。
     * <p>
     * 事件状态只能由最新任务回写；入湖不受此限制，旧任务已上传成功的文件仍应入湖。
     */
    private void completeEventAndDataFiles(TriggerUploadTaskDO task) {
        TriggerEventDO event = requireTriggerEvent(task.getEventId());
        // 跳过上传（REJECTED_UPLOAD）是规则引擎决策终态，不允许被回写为 COMPLETED
        if (!TriggerEventStatus.REJECTED_UPLOAD.equals(event.getEventStatus())
                && !TriggerEventStatus.COMPLETED.equals(event.getEventStatus())
                && !TriggerEventStatus.MERGED.equals(event.getEventStatus())
                && isLatestTaskOfEvent(task)) {
            event.setEventStatus(TriggerEventStatus.COMPLETED);
            triggerEventMapper.updateById(event);
            triggerEventHistoryService.eventStatusChanged(event, task);
        }

        List<TriggerUploadFileDO> allCompletedFiles = selectCompletedFiles(task.getTaskId());

        // 只要存在未入湖文件就全量重新入湖
        List<TriggerUploadFileDO> unsentFiles = selectUnsentDataLakeFiles(task.getTaskId());
        if (!unsentFiles.isEmpty()) {
            sendUploadCompletedMessage(task, event, allCompletedFiles);
        }
    }


    /**
     * 手动触发数据入湖：不等待全部文件上传完成，将当前已完成文件立即入湖。
     * <p>
     * 发送成功后标记 dataLakeSent=true，重复点击不会重复发送；
     * 后续全部完成时自动入湖仍会发送完整文件列表（全量快照），确保下游数据完整。
     *
     * @param eventId 事件 ID
     * @return 本次入湖的文件数量；0 表示无可入湖文件
     */
    public int manualSendDataLake(String eventId) {
        TriggerEventDO event = requireTriggerEvent(eventId);
        TriggerUploadTaskDO task = findUploadTaskByEventId(eventId);
        if (task == null) {
            throw invalidParamException("事件不存在上传任务: " + eventId);
        }

        List<TriggerUploadFileDO> unsentFiles = selectUnsentDataLakeFiles(task.getTaskId());
        if (unsentFiles.isEmpty()) {
            log.info("manualSendDataLake,无未入湖文件,eventId={},taskId={}", eventId, task.getTaskId());
            return 0;
        }

        List<TriggerUploadFileDO> allCompletedFiles = selectCompletedFiles(task.getTaskId());
        sendUploadCompletedMessage(task, event, allCompletedFiles);

        List<TriggerUploadFileDO> remaining = selectUnsentDataLakeFiles(task.getTaskId());
        if (remaining.isEmpty()) {
            triggerEventHistoryService.dataLakeSent(task, allCompletedFiles);
        }
        return allCompletedFiles.size();
    }

    /**
     * 查引用事件的上传文件记录，每个引用事件只取其最新上传任务的那一份。
     * <p>
     * 引用事件若发生过「重新上传」会存在多个任务，按 eventId 直接查会同时查到同一 filePath
     * 的新旧多条记录且状态不一致，过滤与状态复制取到哪条将取决于数据库返回顺序。
     */
    private List<TriggerUploadFileDO> listLatestRefEventFiles(List<String> refEventIds) {
        List<String> latestTaskIds = new ArrayList<>();
        for (String refEventId : refEventIds) {
            TriggerUploadTaskDO refTask = findUploadTaskByEventId(refEventId);
            if (refTask != null) {
                latestTaskIds.add(refTask.getTaskId());
            }
        }
        if (latestTaskIds.isEmpty()) {
            return Collections.emptyList();
        }
        return triggerUploadFileMapper.selectList(Wrappers.<TriggerUploadFileDO>lambdaQuery()
                .in(TriggerUploadFileDO::getTaskId, latestTaskIds));
    }

    /**
     * 根据引用事件已有的上传文件过滤待下发文件列表。
     * 按 filePath 匹配，已存在的文件不再下发（由引用事件上传后联动同步）。
     * <p>
     * 只看引用事件最新任务的文件：引用事件旧任务里失败的文件不应让本事件跳过下发。
     */
    private List<Map<String, Object>> filterFilesByRefEvent(List<String> refEventIds, List<Map<String, Object>> files) {
        List<TriggerUploadFileDO> refFiles = listLatestRefEventFiles(refEventIds);
        if (CollectionUtils.isEmpty(refFiles)) {
            return files;
        }
        Set<String> refFilePaths = new HashSet<>();
        for (TriggerUploadFileDO f : refFiles) {
            refFilePaths.add(f.getFilePath());
        }
        return files.stream()
                .filter(f -> !refFilePaths.contains(Objects.toString(f.get("file_path"), null)))
                .toList();
    }

    /**
     * 复制引用事件文件的状态到新任务的文件记录。
     * 直接复制引用文件当前状态，解决并发问题：文件插入为 PENDING 后，如果引用事件文件已到终态，立即同步避免永久卡住。
     * <p>
     * 只复制引用事件最新任务的文件状态，避免把已被重传取代的旧任务 FAILED 状态复制过来。
     */
    private void syncRefEventFileStates(TriggerUploadTaskDO task, List<String> refEventIds) {
        List<TriggerUploadFileDO> refFiles = listLatestRefEventFiles(refEventIds);
        if (CollectionUtils.isEmpty(refFiles)) {
            return;
        }
        Map<String, TriggerUploadFileDO> refFileMap = new HashMap<>();
        for (TriggerUploadFileDO f : refFiles) {
            refFileMap.put(f.getFilePath(), f);
        }
        List<TriggerUploadFileDO> localFiles = triggerUploadFileMapper.selectList(Wrappers.<TriggerUploadFileDO>lambdaQuery()
                .eq(TriggerUploadFileDO::getTaskId, task.getTaskId()));
        int synced = 0;
        for (TriggerUploadFileDO local : localFiles) {
            // 被云端策略跳过的文件保持 SKIPPED，不被引用事件的完成状态覆盖
            if (TriggerFileStatus.SKIPPED.equals(local.getUploadStatus())) {
                continue;
            }
            TriggerUploadFileDO ref = refFileMap.get(local.getFilePath());
            if (ref == null) {
                continue;
            }
            local.setUploadStatus(ref.getUploadStatus());
            local.setOssBucket(ref.getOssBucket());
            local.setOssKey(ref.getOssKey());
            local.setEtag(ref.getEtag());
            local.setFileSize(ref.getFileSize());
            local.setErrorMessage(ref.getErrorMessage());
            local.setCompletedTime(ref.getCompletedTime());
            triggerUploadFileMapper.updateById(local);
            synced++;
        }
        if (synced > 0) {
            refreshTaskCounters(task.getTaskId());
            completeTaskIfAllFilesFinished(task.getTaskId());
            log.info("syncRefEventFileStates,复制引用事件文件状态,eventId={},taskId={},refEventIds={},synced={}",
                    task.getEventId(), task.getTaskId(), refEventIds, synced);
        }
    }

    /**
     * 联动更新：当某个文件上传完成时，同步更新其他事件 task 中同 filePath 的文件记录。
     * 场景：事件 B 通过 refEventId 引用事件 A 的文件，A 上传完成后 B 的文件也自动标记为完成。
     * <p>
     * 必须排除同事件的其他 task：「重新上传」下同事件的新旧 task 文件路径完全相同，
     * 若不排除，旧任务的迟到回执会直接覆盖新任务刚初始化的 PENDING 文件。
     */
    private void syncFileStatusToRelatedTasks(TriggerUploadFileDO sourceFile, String eventId) {
        List<TriggerUploadFileDO> relatedFiles = triggerUploadFileMapper.selectList(Wrappers.<TriggerUploadFileDO>lambdaQuery()
                .eq(TriggerUploadFileDO::getFilePath, sourceFile.getFilePath())
                .notIn(TriggerUploadFileDO::getTaskId, listTaskIdsOfEvent(eventId)));
        if (CollectionUtils.isEmpty(relatedFiles)) {
            return;
        }
        Set<String> affectedTaskIds = new HashSet<>();
        for (TriggerUploadFileDO related : relatedFiles) {
            // 被云端策略跳过的文件保持 SKIPPED，不被其他任务的上传结果覆盖
            if (TriggerFileStatus.SKIPPED.equals(related.getUploadStatus())) {
                continue;
            }
            related.setOssBucket(sourceFile.getOssBucket());
            related.setOssKey(sourceFile.getOssKey());
            related.setEtag(sourceFile.getEtag());
            related.setFileSize(sourceFile.getFileSize());
            related.setUploadStatus(sourceFile.getUploadStatus());
            related.setErrorMessage(sourceFile.getErrorMessage());
            related.setCompletedTime(sourceFile.getCompletedTime());
            triggerUploadFileMapper.updateById(related);
            affectedTaskIds.add(related.getTaskId());
        }
        for (String taskId : affectedTaskIds) {
            refreshTaskCounters(taskId);
            completeTaskIfAllFilesFinished(taskId);
        }
        log.info("syncFileStatusToRelatedTasks,联动更新文件状态,filePath={},affectedTasks={}", sourceFile.getFilePath(), affectedTaskIds);
    }

    /**
     * 全量联动：将某个 task 中所有已到终态的文件状态同步到其他事件 task 中同 filePath 的记录。
     * 场景：updateAllUploadStatus 兜底更新后，确保引用事件的 task 也得到状态同步。
     * <p>
     * 同样需排除同事件的其他 task，避免旧任务的 FAILED 被灌入重传新任务。
     */
    private void syncAllFileStatusToRelatedTasks(TriggerUploadTaskDO task) {
        List<TriggerUploadFileDO> files = triggerUploadFileMapper.selectList(Wrappers.<TriggerUploadFileDO>lambdaQuery()
                .eq(TriggerUploadFileDO::getTaskId, task.getTaskId()));
        List<String> sameEventTaskIds = listTaskIdsOfEvent(task.getEventId());
        Set<String> affectedTaskIds = new HashSet<>();
        for (TriggerUploadFileDO file : files) {
            if (!isTerminalFileStatus(file.getUploadStatus())) {
                continue;
            }
            List<TriggerUploadFileDO> relatedFiles = triggerUploadFileMapper.selectList(Wrappers.<TriggerUploadFileDO>lambdaQuery()
                    .eq(TriggerUploadFileDO::getFilePath, file.getFilePath())
                    .notIn(TriggerUploadFileDO::getTaskId, sameEventTaskIds));
            for (TriggerUploadFileDO related : relatedFiles) {
                if (isTerminalFileStatus(related.getUploadStatus())) {
                    continue;
                }
                related.setOssBucket(file.getOssBucket());
                related.setOssKey(file.getOssKey());
                related.setEtag(file.getEtag());
                related.setFileSize(file.getFileSize());
                related.setUploadStatus(file.getUploadStatus());
                related.setErrorMessage(file.getErrorMessage());
                related.setCompletedTime(file.getCompletedTime());
                triggerUploadFileMapper.updateById(related);
                affectedTaskIds.add(related.getTaskId());
            }
        }
        for (String taskId : affectedTaskIds) {
            refreshTaskCounters(taskId);
            completeTaskIfAllFilesFinished(taskId);
        }
        if (!affectedTaskIds.isEmpty()) {
            log.info("syncAllFileStatusToRelatedTasks,全量联动更新文件状态,taskId={},affectedTasks={}", task.getTaskId(), affectedTaskIds);
        }
    }

    private void sendUploadCompletedMessage(TriggerUploadTaskDO task, TriggerEventDO event, List<TriggerUploadFileDO> filesToSend) {
        if (CollectionUtils.isEmpty(filesToSend)) {
            return;
        }
        // 入湖按 task 级原子处理：存在缺 oss_key 的文件时整体不发送，避免下游收到文件列表不完整的任务完成事件
        List<String> ossKeyMissingFiles = filesToSend.stream()
                .filter(file -> !StringUtils.hasText(file.getOssKey()))
                .map(TriggerUploadFileDO::getFilePath)
                .toList();
        if (!ossKeyMissingFiles.isEmpty()) {
            log.warn("sendUploadCompletedMessage,存在缺失 oss_key 的文件整体暂缓入湖,eventId={},taskId={},files={}", task.getEventId(), task.getTaskId(), ossKeyMissingFiles);
            return;
        }

        List<TriggerUploadCompletedMessage.FileInfo> fileInfos = new ArrayList<>();
        for (TriggerUploadFileDO file : filesToSend) {
            fileInfos.add(TriggerUploadCompletedMessage.FileInfo.builder()
                    .filePath(file.getFilePath())
                    .fileName(file.getFileName())
                    .fileType(file.getFileType())
                    .fileSize(file.getFileSize())
                    .ossPath(buildBosAddress(file))
                    .etag(file.getEtag())
                    .build());
        }

        TriggerUploadCompletedMessage message = TriggerUploadCompletedMessage.builder()
                .taskId(task.getTaskId())
                .eventId(task.getEventId())
                .triggerId(event.getTriggerId())
                .triggerName(event.getTriggerName())
                .vehicleId(event.getReportedVehicleId())
                .vin(event.getVehicleId())
                .triggerTime(event.getTriggerTime())
                .priority(event.getPriority())
                .pingcodeId(event.getPingcodeId())
                .pingcodeNo(event.getPingcodeNo())
                .files(fileInfos)
                .build();
        try {
            dataLakeEventProducer.sendTriggerUploadCompleted(message);
            // MQ 发送成功后统一标记，发送失败则整体保持未入湖等待下次补偿
            for (TriggerUploadFileDO file : filesToSend) {
                file.setDataLakeSent(true);
                triggerUploadFileMapper.updateById(file);
            }
            log.info("sendUploadCompletedMessage,数据入湖 MQ 已发送并标记,eventId={},taskId={},fileCount={}",
                    task.getEventId(), task.getTaskId(), filesToSend.size());
        } catch (Exception e) {
            log.warn("sendUploadCompletedMessage,MQ发送失败(不标记已入湖),eventId={},taskId={},Exception={}",
                    task.getEventId(), task.getTaskId(), e.getMessage(), e);
        }
    }

    private String resolveOssBucket(TriggerUploadSingleStatusReqVO reqVO) {
        String bucket = reqVO.getOssBucket();
        return defaultString(bucket, bosProperties.getTriggerBucketName());
    }

    private String buildBosAddress(TriggerUploadFileDO file) {
        if (file == null || !StringUtils.hasText(file.getOssKey())) {
            return null;
        }
        return "bos://%s/%s".formatted(file.getOssBucket(), file.getOssKey());
    }

    private void publishUploadAuth(TriggerUploadTaskDO task, TriggerEventDO event, List<Map<String, Object>> files, BosCredentialsVO credentials, String uploadPrefix) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("task_id", task.getTaskId());
        body.put("event_id", task.getEventId());
        body.put("sts_credentials", toStsCredentialsPayload(credentials));
        body.put("bucket", bosProperties.getTriggerBucketName());
        body.put("region", bosProperties.getRegion());
        body.put("endpoint", bosProperties.getEndpoint());
        body.put("upload_prefix", uploadPrefix);
        body.put("files", toUploadAuthFiles(files));
        body.put("upload_strategy", defaultUploadStrategy(task.getUploadStrategyJson()));
        downlinkPublisher.publishDownlink(task.getVehicleId(), "upload/auth", body);
    }

    private BosCredentialsVO requestTriggerStsCredentials(String uploadPrefix) {
        BosCredentialsVO credentials = bosUtil.getSessionToken(
                bosProperties.getTriggerBucketName(),
                uploadPrefix,
                bosProperties.getTriggerStsDurationSeconds(),
                bosProperties.getTriggerStsPermissions());
        if (credentials == null) {
            throw new IllegalStateException("申请 Trigger 上传 STS 凭证失败");
        }
        return credentials;
    }

    private Map<String, Object> buildStsMeta(BosCredentialsVO credentials, String uploadPrefix) {
        Map<String, Object> meta = new LinkedHashMap<>();
        meta.put("bucket", bosProperties.getTriggerBucketName());
        meta.put("region", bosProperties.getRegion());
        meta.put("endpoint", bosProperties.getEndpoint());
        meta.put("upload_prefix", uploadPrefix);
        meta.put("duration_seconds", bosProperties.getTriggerStsDurationSeconds());
        meta.put("access_key_id", credentials.getAccessKeyId());
        meta.put("expiration", expirationValue(credentials));
        return meta;
    }

    private Map<String, Object> toStsCredentialsPayload(BosCredentialsVO credentials) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("access_key_id", credentials.getAccessKeyId());
        payload.put("secret_access_key", credentials.getSecretAccessKey());
        payload.put("session_token", credentials.getSessionToken());
        payload.put("expiration", expirationValue(credentials));
        return payload;
    }

    private List<Map<String, Object>> toUploadAuthFiles(List<Map<String, Object>> files) {
        if (CollectionUtils.isEmpty(files)) {
            return Collections.emptyList();
        }
        List<Map<String, Object>> authFiles = new ArrayList<>();
        for (Map<String, Object> file : files) {
            String filePath = Objects.toString(file.get("file_path"), null);
            if (!StringUtils.hasText(filePath)) {
                continue;
            }
            Map<String, Object> authFile = new LinkedHashMap<>();
            authFile.put("file_path", filePath);
            authFile.put("oss_object", fileName(filePath));
            authFile.put("priority", 1);
            authFile.put("max_retries", 3);
            authFiles.add(authFile);
        }
        return authFiles;
    }

    private Map<String, Object> defaultUploadStrategy(Map<String, Object> uploadStrategy) {
        if (uploadStrategy != null && !uploadStrategy.isEmpty()) {
            return uploadStrategy;
        }
        Map<String, Object> strategy = new LinkedHashMap<>();
        strategy.put("max_concurrent", 1);
        strategy.put("rate_limit_kbps", 2048);
        strategy.put("part_size_mb", 8);
        strategy.put("allow_cellular", true);
        return strategy;
    }

    private Object expirationValue(BosCredentialsVO credentials) {
        String expiration = credentials.getExpiration();
        if (!StringUtils.hasText(expiration)) {
            return null;
        }
        try {
            return ZonedDateTime.parse(expiration).toInstant().toEpochMilli();
        } catch (Exception ignored) {
            return expiration;
        }
    }

    private String buildTriggerUploadPrefix(String productKey, String vehicleId, String eventId, LocalDateTime triggerTime) {
        LocalDateTime time = triggerTime == null ? now() : triggerTime;
        String date = time.format(DateTimeFormatter.BASIC_ISO_DATE);
        String root = defaultString(bosProperties.getTriggerUploadPrefixRoot(), "back_data/trigger_data");
        if (root.endsWith("/")) {
            root = root.substring(0, root.length() - 1);
        }
        return "%s/%s/%s/%s/%s/".formatted(root, productKey, date, vehicleId, eventId);
    }

    /**
     * 取任务的上传前缀：优先复用签发 STS 时记录的前缀，缺失则按事件触发时间重建。
     *
     * @param event 已加载的事件，为 null 时按 eventId 重新查询
     */
    private String resolveUploadPrefix(TriggerUploadTaskDO task, TriggerEventDO event) {
        String uploadPrefix = Objects.toString(task.getStsMetaJson() == null ? null : task.getStsMetaJson().get("upload_prefix"), null);
        if (StringUtils.hasText(uploadPrefix)) {
            return uploadPrefix;
        }
        TriggerEventDO target = event != null ? event : requireTriggerEvent(task.getEventId());
        return buildTriggerUploadPrefix("L4", task.getVehicleId(), task.getEventId(), target.getTriggerTime());
    }

    private void publishTokenRefresh(TriggerUploadTaskDO task, BosCredentialsVO credentials) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("task_id", task.getTaskId());
        body.put("sts_credentials", toStsCredentialsPayload(credentials));
        downlinkPublisher.publishDownlink(task.getVehicleId(), "token/refresh", body);
    }

    public void handleUploadAuthAck(JsonNode body) {
        String taskId = textValue(body, "task_id", "taskId");
        TriggerUploadTaskDO task = getUploadTask(taskId);
        if (task == null) {
            log.warn("handleUploadAuthAck,上传任务不存在,taskId={},eventId={}", taskId, textValue(body, "event_id", "eventId"));
            return;
        }
        TriggerTaskStatus targetStatus = "accepted".equals(textValue(body, "status"))
                ? TriggerTaskStatus.UPLOADING
                : TriggerTaskStatus.FAILED;
        TriggerUploadTaskDO update = new TriggerUploadTaskDO();
        update.setTaskStatus(targetStatus);
        update.setUpdater(operatorResolver.currentOperatorName());
        int updated = triggerUploadTaskMapper.update(update, Wrappers.<TriggerUploadTaskDO>lambdaUpdate()
                .eq(TriggerUploadTaskDO::getId, task.getId())
                .notIn(TriggerUploadTaskDO::getTaskStatus, TriggerTaskStatus.COMPLETED, TriggerTaskStatus.FAILED, TriggerTaskStatus.MERGED));
        if (updated <= 0) {
            log.info("handleUploadAuthAck,任务已是终态,忽略迟到 ACK,taskId={},status={}", taskId, task.getTaskStatus());
            return;
        }
        // 过期任务收到 ack 视为恢复上传，单独记一条历史，便于与 markExpiredTasks 的过期记录对账
        if (TriggerTaskStatus.EXPIRED.equals(task.getTaskStatus())
                && TriggerTaskStatus.UPLOADING.equals(targetStatus)) {
            task.setTaskStatus(targetStatus);
            triggerEventHistoryService.uploadTaskResumed(task);
            log.info("handleUploadAuthAck,过期任务收到车端 ack 恢复上传,eventId={},taskId={}", task.getEventId(), taskId);
        }
    }

    public void handleTokenRefreshRequest(JsonNode body, String vin) {
        String taskId = textValue(body, "task_id", "taskId");
        TriggerUploadTaskDO task = getUploadTask(taskId);
        if (task == null) {
            log.warn("handleTokenRefreshRequest,上传任务不存在,vin={},taskId={},eventId={},reason={}",
                    vin, taskId, textValue(body, "event_id", "eventId"), textValue(body, "reason"));
            return;
        }
        String uploadPrefix = resolveUploadPrefix(task, null);
        BosCredentialsVO credentials = requestTriggerStsCredentials(uploadPrefix);
        task.setStsMetaJson(buildStsMeta(credentials, uploadPrefix));
        triggerUploadTaskMapper.updateById(task);
        publishTokenRefresh(task, credentials);
    }

    public TriggerUploadFilesReqVO toUploadFilesReq(String vin, JsonNode body, String upstreamMessageId) {
        TriggerUploadFilesReqVO reqVO = new TriggerUploadFilesReqVO();
        reqVO.setVehicleId(firstText(vin, textValue(body, "vin"), textValue(body, "vehicle_id", "vehicleId")));
        reqVO.setTaskIds(toStringList(nodeValue(body, "task_ids", "taskIds")));
        reqVO.setMaxTasks(intValue(body, "max_tasks", "maxTasks"));
        reqVO.setReason(textValue(body, "reason"));
        reqVO.setUpstreamMessageId(upstreamMessageId);
        return reqVO;
    }

    /**
     * 车端主动获取待上传文件列表（trigger.upload.files）。
     * <p>
     * 上传模块重启或本地任务缓存失效时车端发起该请求，云端按车辆维度返回仍需上传的任务与文件，
     * 每个任务重新签发 STS 一并下发，避免车端拉到列表后再单独发 Token 刷新请求。
     */
    public void handleUploadFilesRequest(TriggerUploadFilesReqVO reqVO) {
        if (!StringUtils.hasText(reqVO.getVehicleId())) {
            log.warn("handleUploadFilesRequest,车辆标识为空,taskIds={},reason={}", reqVO.getTaskIds(), reqVO.getReason());
            return;
        }
        boolean taskSpecified = !CollectionUtils.isEmpty(reqVO.getTaskIds());
        List<TriggerUploadTaskDO> tasks = listPendingUploadTasks(reqVO, taskSpecified);
        List<Map<String, Object>> items = new ArrayList<>();
        for (TriggerUploadTaskDO task : tasks) {
            Map<String, Object> item = buildUploadFilesItem(task, taskSpecified);
            if (item != null) {
                items.add(item);
            }
        }
        // 无待上传任务时也要回一个空数组，让车端能清掉本地残留进度
        publishUploadFilesResponse(reqVO, items);
        log.info("handleUploadFilesRequest,已下发待上传文件列表,vehicleId={},reason={},taskIds={},maxTasks={},candidateTasks={},responseTasks={}", reqVO.getVehicleId(), reqVO.getReason(), reqVO.getTaskIds(), reqVO.getMaxTasks(), tasks.size(), items.size());
    }

    /**
     * 查车辆当前仍需上传的任务。
     * <p>
     * 车端指定 task_ids 时只按任务查（仍限定本车，避免拉到其他车的任务），
     * 否则取该车全部未到终态的任务；两种方式都不超过 max_tasks 上限。
     */
    private List<TriggerUploadTaskDO> listPendingUploadTasks(TriggerUploadFilesReqVO reqVO, boolean taskSpecified) {
        int maxTasks = resolveMaxTasks(reqVO.getMaxTasks());
        return triggerUploadTaskMapper.selectList(Wrappers.<TriggerUploadTaskDO>lambdaQuery()
                .eq(TriggerUploadTaskDO::getVehicleId, reqVO.getVehicleId())
                .ne(TriggerUploadTaskDO::getDeleted, true)
                .in(taskSpecified, TriggerUploadTaskDO::getTaskId, reqVO.getTaskIds())
                .in(!taskSpecified, TriggerUploadTaskDO::getTaskStatus,
                        TriggerTaskStatus.PENDING,
                        TriggerTaskStatus.AUTHORIZED,
                        TriggerTaskStatus.UPLOADING,
                        TriggerTaskStatus.EXPIRED)
                .orderByDesc(TriggerUploadTaskDO::getId)
                .last("limit " + maxTasks));
    }

    private int resolveMaxTasks(Integer maxTasks) {
        if (maxTasks == null || maxTasks <= 0) {
            return UPLOAD_FILES_DEFAULT_MAX_TASKS;
        }
        return Math.min(maxTasks, UPLOAD_FILES_MAX_TASKS_LIMIT);
    }

    /**
     * 组装单个任务的待上传响应项，返回 null 表示该任务不下发。
     *
     * @param taskSpecified 车端是否显式指定了任务。显式指定时即使已无待传文件也返回空 files，
     *                      让车端能确认该任务无需继续上传
     */
    private Map<String, Object> buildUploadFilesItem(TriggerUploadTaskDO task, boolean taskSpecified) {
        if (!isLatestTaskOfEvent(task)) {
            log.info("buildUploadFilesItem,任务不是事件最新任务不再下发,vehicleId={},eventId={},taskId={}", task.getVehicleId(), task.getEventId(), task.getTaskId());
            return null;
        }
        if (!tryIncrementDeliverCount(task.getTaskId())) {
            log.info("buildUploadFilesItem,任务已达最大下发次数不再下发,vehicleId={},taskId={},maxDeliverCount={}", task.getVehicleId(), task.getTaskId(), UPLOAD_FILES_MAX_DELIVER_COUNT);
            return null;
        }
        TriggerEventDO event = getTriggerEvent(task.getEventId());
        if (event == null || TriggerEventStatus.REJECTED_UPLOAD.equals(event.getEventStatus())) {
            log.info("buildUploadFilesItem,事件不存在或已禁止上传不再下发,eventId={},taskId={},eventStatus={}", task.getEventId(), task.getTaskId(), event == null ? null : event.getEventStatus());
            return null;
        }
        List<TriggerUploadFileDO> pendingFiles = listPendingUploadFiles(task.getTaskId());
        if (pendingFiles.isEmpty() && !taskSpecified) {
            return null;
        }
        String uploadPrefix = resolveUploadPrefix(task, event);
        BosCredentialsVO credentials;
        try {
            // sts_meta 不保存 secret_access_key 与 session_token，旧凭证无法重新下发，只能重新签发
            credentials = requestTriggerStsCredentials(uploadPrefix);
        } catch (RuntimeException e) {
            log.warn("buildUploadFilesItem,申请 STS 凭证失败跳过该任务,eventId={},taskId={},Exception={}", task.getEventId(), task.getTaskId(), e.getMessage(), e);
            return null;
        }
        applyRefreshedStsMeta(task, credentials, uploadPrefix, pendingFiles.isEmpty());
        return buildUploadFilesPayloadItem(event, task, pendingFiles, credentials, uploadPrefix);
    }

    private Map<String, Object> buildUploadFilesPayloadItem(TriggerEventDO event, TriggerUploadTaskDO task, List<TriggerUploadFileDO> files, BosCredentialsVO credentials, String uploadPrefix) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("event", toUploadFilesEvent(event));
        item.put("task", toUploadFilesTask(task));
        item.put("sts_credentials", toStsCredentialsPayload(credentials));
        item.put("bucket", bosProperties.getTriggerBucketName());
        item.put("region", bosProperties.getRegion());
        item.put("endpoint", bosProperties.getEndpoint());
        item.put("upload_prefix", uploadPrefix);
        item.put("files", toUploadFilesPayload(files));
        item.put("upload_strategy", defaultUploadStrategy(task.getUploadStrategyJson()));
        return item;
    }

    /**
     * 回写重新签发的 STS 元数据。
     * <p>
     * 过期任务拿到新凭证等同于车端恢复上传，与 upload/auth ack 的恢复路径一致改回 AUTHORIZED，
     * 否则 markExpiredTasks 与状态聚合会一直把它当过期任务处理。
     */
    private void applyRefreshedStsMeta(TriggerUploadTaskDO task, BosCredentialsVO credentials, String uploadPrefix, boolean noPendingFile) {
        boolean resumed = TriggerTaskStatus.EXPIRED.equals(task.getTaskStatus()) && !noPendingFile;
        task.setStsMetaJson(buildStsMeta(credentials, uploadPrefix));
        task.setUpdater(operatorResolver.currentOperatorName());
        if (resumed) {
            task.setTaskStatus(TriggerTaskStatus.AUTHORIZED);
        }
        triggerUploadTaskMapper.updateById(task);
        if (resumed) {
            triggerEventHistoryService.uploadTaskResumed(task);
            log.info("applyRefreshedStsMeta,过期任务因车端拉取列表恢复上传,eventId={},taskId={}", task.getEventId(), task.getTaskId());
        }
    }

    /**
     * 原子递增任务的下发次数，超过上限返回 false。
     */
    private boolean tryIncrementDeliverCount(String taskId) {
        String key = TriggerRedisKeyConstants.UPLOAD_FILES_DELIVER_COUNT + taskId;
        var atomicLong = redissonClient.getAtomicLong(key);
        long count = atomicLong.incrementAndGet();
        if (count == 1) {
            atomicLong.expire(7, TimeUnit.DAYS);
        }
        return count <= UPLOAD_FILES_MAX_DELIVER_COUNT;
    }

    /**
     * 查任务中仍需上传的文件：已完成和已跳过的不再下发，失败文件允许车端重试。
     */
    private List<TriggerUploadFileDO> listPendingUploadFiles(String taskId) {
        return triggerUploadFileMapper.selectList(Wrappers.<TriggerUploadFileDO>lambdaQuery()
                .eq(TriggerUploadFileDO::getTaskId, taskId)
                .in(TriggerUploadFileDO::getUploadStatus,
                        TriggerFileStatus.PENDING,
                        TriggerFileStatus.FAILED)
                .orderByAsc(TriggerUploadFileDO::getId));
    }

    private Map<String, Object> toUploadFilesEvent(TriggerEventDO event) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("event_id", event.getEventId());
        payload.put("trigger_id", event.getTriggerId());
        payload.put("trigger_name", event.getTriggerName());
        payload.put("trigger_time", toEpochMilli(event.getTriggerTime()));
        payload.put("priority", event.getPriority());
        payload.put("event_status", event.getEventStatus() == null ? null : event.getEventStatus().getCode());
        return payload;
    }

    private Map<String, Object> toUploadFilesTask(TriggerUploadTaskDO task) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("task_id", task.getTaskId());
        payload.put("task_status", task.getTaskStatus() == null ? null : task.getTaskStatus().getCode());
        payload.put("created_time", toEpochMilli(task.getCreateTime()));
        return payload;
    }

    private List<Map<String, Object>> toUploadFilesPayload(List<TriggerUploadFileDO> files) {
        List<Map<String, Object>> payloads = new ArrayList<>();
        for (TriggerUploadFileDO file : files) {
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("file_path", file.getFilePath());
            payload.put("oss_object", fileName(file.getFilePath()));
            payload.put("file_size", file.getFileSize());
            payload.put("file_type", file.getFileType());
            payload.put("priority", 1);
            payload.put("max_retries", 3);
            payload.put("upload_status", file.getUploadStatus() == null ? null : file.getUploadStatus().getCode());
            payloads.add(payload);
        }
        return payloads;
    }

    private void publishUploadFilesResponse(TriggerUploadFilesReqVO reqVO, List<Map<String, Object>> items) {
        publishUploadFilesResponse(reqVO.getVehicleId(), items, reqVO.getUpstreamMessageId());
    }

    private void publishUploadFilesResponse(String vehicleId, List<Map<String, Object>> items, String upstreamMessageId) {
        Map<String, Object> wrapped = new LinkedHashMap<>();
        wrapped.put("body", items);
        downlinkPublisher.publishDownlinkArray(vehicleId, "upload/files", wrapped, upstreamMessageId);
    }

    private TriggerEventDO getTriggerEvent(String eventId) {
        return triggerEventMapper.selectOne(Wrappers.<TriggerEventDO>lambdaQuery()
                .eq(TriggerEventDO::getEventId, eventId)
                .ne(TriggerEventDO::getDeleted, true)
                .last("limit 1"));
    }

    private TriggerEventDO requireTriggerEvent(String eventId) {
        TriggerEventDO data = getTriggerEvent(eventId);
        if (data == null) {
            throw new IllegalArgumentException("trigger event not found: " + eventId);
        }
        return data;
    }

    private TriggerUploadTaskDO requireUploadTask(String taskId) {
        TriggerUploadTaskDO data = getUploadTask(taskId);
        if (data == null) {
            throw new IllegalArgumentException("upload task not found: " + taskId);
        }
        return data;
    }

    /** 文件状态计数：已完成、已失败、已到终态（含 SKIPPED）。 */
    private record FileCounters(int completed, int failed, int terminal) {}

    private FileCounters countFileCounters(List<TriggerUploadFileDO> files) {
        int completed = 0, failed = 0, terminal = 0;
        for (TriggerUploadFileDO file : files) {
            if (TriggerFileStatus.COMPLETED.equals(file.getUploadStatus())) { completed++; terminal++; }
            else if (TriggerFileStatus.FAILED.equals(file.getUploadStatus())) { failed++; terminal++; }
            else if (TriggerFileStatus.SKIPPED.equals(file.getUploadStatus())) { terminal++; }
        }
        return new FileCounters(completed, failed, terminal);
    }

    // =========================== 过期任务标记 ===========================

    /**
     * 标记过期上传任务：STS 凭证已过期且状态仍为 UPLOADING/AUTHORIZED/PENDING 的任务更新为 EXPIRED。
     * PENDING 为任务已创建但上传授权下发失败而滞留，其 STS 过期后同样标记，避免永久僵尸任务。
     */
    public int markExpiredTasks() {
        List<TriggerUploadTaskDO> tasks = triggerUploadTaskMapper.selectList(
                Wrappers.<TriggerUploadTaskDO>lambdaQuery()
                        .in(TriggerUploadTaskDO::getTaskStatus,
                                TriggerTaskStatus.UPLOADING,
                                TriggerTaskStatus.AUTHORIZED,
                                TriggerTaskStatus.PENDING)
                        .isNotNull(TriggerUploadTaskDO::getStsMetaJson)
        );
        if (CollectionUtils.isEmpty(tasks)) {
            return 0;
        }
        long nowMillis = System.currentTimeMillis();
        int expiredCount = 0;
        for (TriggerUploadTaskDO task : tasks) {
            Long expiration = parseExpiration(task.getStsMetaJson());
            if (expiration == null || expiration <= nowMillis) {
                if (allUploadFilesTerminal(task)) {
                    aggregateUploadTaskStatus(task.getTaskId());
                    log.info("markExpiredTasks,任务文件已全部终态，触发聚合并跳过过期,eventId={},taskId={},expiration={}", task.getEventId(), task.getTaskId(), expiration);
                    continue;
                }
                TriggerUploadTaskDO update = new TriggerUploadTaskDO();
                update.setTaskStatus(TriggerTaskStatus.EXPIRED);
                int updated = triggerUploadTaskMapper.update(update, Wrappers.<TriggerUploadTaskDO>lambdaUpdate()
                        .eq(TriggerUploadTaskDO::getId, task.getId())
                        .in(TriggerUploadTaskDO::getTaskStatus,
                                TriggerTaskStatus.UPLOADING,
                                TriggerTaskStatus.AUTHORIZED,
                                TriggerTaskStatus.PENDING));
                if (updated <= 0) {
                    continue;
                }
                task.setTaskStatus(TriggerTaskStatus.EXPIRED);
                triggerEventHistoryService.uploadTaskExpired(task);
                expiredCount++;
                log.info("markExpiredTasks,任务已过期,eventId={},taskId={},expiration={}", task.getEventId(), task.getTaskId(), expiration);
            }
        }
        return expiredCount;
    }

    private boolean allUploadFilesTerminal(TriggerUploadTaskDO task) {
        List<TriggerUploadFileDO> files = triggerUploadFileMapper.selectList(Wrappers.<TriggerUploadFileDO>lambdaQuery()
                .eq(TriggerUploadFileDO::getTaskId, task.getTaskId()));
        if (CollectionUtils.isEmpty(files) || task.getTotalFiles() == null || files.size() < task.getTotalFiles()) {
            return false;
        }
        for (TriggerUploadFileDO file : files) {
            if (!TriggerFileStatus.COMPLETED.equals(file.getUploadStatus())
                    && !TriggerFileStatus.FAILED.equals(file.getUploadStatus())
                    && !TriggerFileStatus.SKIPPED.equals(file.getUploadStatus())) {
                return false;
            }
        }
        return true;
    }

    private Long parseExpiration(Map<String, Object> stsMetaJson) {
        if (stsMetaJson == null) {
            return null;
        }
        Object expiration = stsMetaJson.get("expiration");
        if (expiration instanceof Number number) {
            return number.longValue();
        }
        if (expiration instanceof String str) {
            try {
                return Long.parseLong(str);
            } catch (NumberFormatException ignored) {
                return null;
            }
        }
        return null;
    }

    private record UploadDecision(boolean allowed,
                                  String reason,
                                  String uploadPriority,
                                  Map<String, Object> uploadStrategy,
                                  List<Map<String, Object>> files,
                                  List<Map<String, Object>> skippedFiles,
                                  UploadRuleEnginePolicyService.QuotaCheck quota) {

        private static UploadDecision allowed(String uploadPriority,
                                              Map<String, Object> uploadStrategy,
                                              List<Map<String, Object>> files,
                                              List<Map<String, Object>> skippedFiles,
                                              UploadRuleEnginePolicyService.QuotaCheck quota) {
            return new UploadDecision(true, null, uploadPriority, uploadStrategy, files, skippedFiles, quota);
        }

        private static UploadDecision rejected() {
            return rejected("事件无上报文件");
        }

        private static UploadDecision rejected(String reason) {
            return new UploadDecision(false, reason, null, Collections.emptyMap(), Collections.emptyList(), Collections.emptyList(), null);
        }
    }
}
