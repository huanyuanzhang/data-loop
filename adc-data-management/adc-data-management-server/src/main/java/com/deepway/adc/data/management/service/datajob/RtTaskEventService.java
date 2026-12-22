package com.deepway.adc.data.management.service.datajob;

import cn.hutool.core.date.DateUtil;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.deepway.adc.data.management.request.PingCodeWebhookReq;
import com.deepway.adc.data.management.framework.pingcode.config.PingCodeProperties;
import com.deepway.adc.data.management.controller.admin.pingcode.vo.AutoSlicePingCodeRespVO;
import com.deepway.adc.data.management.framework.pingcode.core.PingCodeFeignClient;
import com.deepway.adc.data.management.framework.pingcode.core.PingCodePageResult;
import com.deepway.adc.data.management.framework.pingcode.core.PingCodeResult;
import com.deepway.adc.data.management.framework.pingcode.core.PingCodeWorkItemResp;
import com.deepway.adc.data.management.framework.pingcode.core.ProjectWorkItemResp;
import com.deepway.adc.data.management.framework.pingcode.core.TransitionHistoryResp;
import com.deepway.adc.data.management.framework.pingcode.core.WorkItemReq;
import com.deepway.adc.data.management.infrastructure.enums.DataStatusEnum;
import com.deepway.adc.data.management.repository.PingCodeCacheRepository;
import com.deepway.adc.data.management.repository.RtTaskEventsRepository;
import com.deepway.adc.data.management.repository.entity.RtTaskEventsDO;
import com.deepway.adc.data.management.repository.entity.query.RtTaskEventsQuery;
import com.deepway.adc.data.management.service.dto.SceneDataAddress;
import com.deepway.adc.data.management.service.dto.SceneDataAddressBundle;
import com.deepway.adc.data.management.service.datajob.constant.BizConstant;
import com.deepway.adc.data.management.service.datajob.entity.DataSceneIndexDO;
import com.deepway.adc.data.management.service.datajob.entity.DataJobReqDO;
import com.deepway.adc.data.management.service.datajob.entity.DataJobDO;
import com.deepway.adc.data.management.service.datajob.enums.RawDataCarType;
import com.deepway.adc.data.management.service.datajob.enums.ReqJobOrigin;
import com.deepway.adc.data.management.service.datajob.enums.SceneType;
import com.deepway.adc.data.management.service.datajob.enums.StatusCause;
import com.deepway.adc.data.management.service.datajob.model.DataJobCreateRequest;
import com.deepway.adc.data.management.service.datajob.model.DataJobCreateResponse;
import com.deepway.adc.data.management.service.datajob.model.TimeSliceParam;
import com.deepway.adc.data.management.service.datajob.repository.DataJobReqRepository;
import com.deepway.adc.data.management.service.datajob.repository.DataJobRepository;
import com.deepway.adc.data.management.service.datajob.repository.DataSceneIndexRepository;
import com.deepway.adc.data.management.util.BosUtil;
import com.deepway.adc.data.management.util.PingCodeUtils;
import com.deepway.adc.data.management.util.VehicleNoUtils;
import lombok.extern.slf4j.Slf4j;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import org.springframework.stereotype.Service;
import org.springframework.util.CollectionUtils;
import org.springframework.util.StringUtils;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * 任务事件服务（仅包含 syncTuiWorkItems 所需方法）
 */
@Service
@Slf4j
public class RtTaskEventService {

    private static final long DEFAULT_PAGE_SIZE = 50;
    private static final long BUG_ID_UPDATE_LOOKBACK_HOURS = 96;
    private static final int NORMAL_STATUS = 0;
    private static final int PENDING_DATA_STATUS = 1;
    private static final String SCENE_DATA_ALG = "ALG";
    private static final String SCENE_DATA_PNC = "PNC";
    private static final String SCENE_DATA_CAN = "CAN";
    private static final String SCENE_DATA_LOG = "LOG";
    private static final int DATA_JOB_SYNCED = 1;
    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper();

    /** 事件级变更处理分布式锁 key 前缀 */
    private static final String EVENT_CHANGE_LOCK_PREFIX = "data:mgmt:pingcode:event:";

    // 切片异常标签 option _id（固定值，与 PingCode qiepianyichangbiaoqian 选项对应）
    private static final String LABEL_RAW_DATA_MISSING = "6a1f87e383e3f82000f55e47";   // 1. 原始数据缺失
    private static final String LABEL_MASTER_DATA_MISSING = "6a1f87e383e3f82000f55e48";  // 2. 主板数据缺失
    private static final String LABEL_SLAVE_DATA_MISSING = "6a1f87e383e3f82000f55e49";   // 3. 从板数据缺失
    
    private final RtTaskEventsRepository taskEventsRepository;
    private final PingCodeFeignClient pingCodeFeignClient;
    private final PingCodeProperties pingCodeProperties;
    private final DataJobService dataJobService;
    private final PingCodeCacheRepository pingCodeCacheRepository;
    private final DataSceneIndexRepository dataSceneIndexRepository;
    private final BosUtil bosUtil;
    private final DataJobReqRepository dataJobReqRepository;
    private final DataJobRepository dataJobRepository;
    private final RedissonClient redissonClient;

    public RtTaskEventService(RtTaskEventsRepository taskEventsRepository,
                              PingCodeFeignClient pingCodeFeignClient,
                              PingCodeProperties pingCodeProperties,
                              DataJobService dataJobService,
                              PingCodeCacheRepository pingCodeCacheRepository,
                              DataSceneIndexRepository dataSceneIndexRepository,
                              BosUtil bosUtil,
                              DataJobReqRepository dataJobReqRepository,
                              DataJobRepository dataJobRepository,
                              RedissonClient redissonClient) {
        this.taskEventsRepository = taskEventsRepository;
        this.pingCodeFeignClient = pingCodeFeignClient;
        this.pingCodeProperties = pingCodeProperties;
        this.dataJobService = dataJobService;
        this.pingCodeCacheRepository = pingCodeCacheRepository;
        this.dataSceneIndexRepository = dataSceneIndexRepository;
        this.bosUtil = bosUtil;
        this.dataJobReqRepository = dataJobReqRepository;
        this.dataJobRepository = dataJobRepository;
        this.redissonClient = redissonClient;
    }

    /**
     * 根据错误信息匹配切片异常标签 option _id。
     * 基于 Go 端 job_manager.go 的错误文案硬编码匹配：
     * <ul>
     *   <li>"master和slave数据目录" / "关联的EBAG文件" / "找不到关联的bag数据" → 1. 原始数据缺失</li>
     *   <li>"master数据目录" → 2. 主板数据缺失</li>
     *   <li>"slave数据目录" → 3. 从板数据缺失</li>
     * </ul>
     * 注意：master和slave 必须放在单独检查之前，避免被子串误匹配。
     *
     * @return 匹配到的 option _id，无匹配返回 null
     */
    private String matchExceptionLabel(String errorMsg) {
        if (!StringUtils.hasText(errorMsg)) {
            return null;
        }
        // 1. 原始数据缺失：master+slave 都找不到 / 无 BAG / 无 EBAG
        if (errorMsg.contains("master和slave数据目录")
                || errorMsg.contains("关联的EBAG文件")
                || errorMsg.contains("找不到关联的bag数据")) {
            log.info("matchExceptionLabel: 匹配到 [1.原始数据缺失], optionId={}", LABEL_RAW_DATA_MISSING);
            return LABEL_RAW_DATA_MISSING;
        }
        // 2. 主板数据缺失：仅 master 找不到
        if (errorMsg.contains("master数据目录")) {
            log.info("matchExceptionLabel: 匹配到 [2.主板数据缺失], optionId={}", LABEL_MASTER_DATA_MISSING);
            return LABEL_MASTER_DATA_MISSING;
        }
        // 3. 从板数据缺失：仅 slave 找不到
        if (errorMsg.contains("slave数据目录")) {
            log.info("matchExceptionLabel: 匹配到 [3.从板数据缺失], optionId={}", LABEL_SLAVE_DATA_MISSING);
            return LABEL_SLAVE_DATA_MISSING;
        }
        return null;
    }

    /**
     * 更新 PingCode 工作项的切片异常标签。
     *
     * @param workItemId PingCode 工作项 ID
     * @param optionId   标签 option _id，null 表示清空标签
     */
    private void updatePingCodeExceptionLabel(String workItemId, String projectId, String optionId) {
        String propertyKey = pingCodeProperties.getExceptionLabelPropertyKey(projectId);
        WorkItemReq req = new WorkItemReq();
        req.setId(workItemId);
        Map<String, Object> properties = new HashMap<>();
        properties.put(propertyKey, optionId);
        req.setProperties(properties);
        pingCodeFeignClient.patchWorkItem(workItemId, req);
        log.info("updatePingCodeExceptionLabel: workItemId={}, optionId={}", workItemId, optionId);
    }

    /**
     * 批量查询已存在的 pingcodeBugId。
     */
    public Set<String> findExistingPingcodeBugIds(List<String> bugIds) {
        if (CollectionUtils.isEmpty(bugIds)) {
            return Collections.emptySet();
        }
        return taskEventsRepository.lambdaQuery()
                .select(RtTaskEventsDO::getPingcodeBugId)
                .in(RtTaskEventsDO::getPingcodeBugId, bugIds)
                .list()
                .stream()
                .map(RtTaskEventsDO::getPingcodeBugId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());
    }

    /**
     * 查询已存在但数据作业尚未同步的记录，并触发重试创建任务
     */
    public void retryPendingL4DataSync(List<String> bugIds) {
        if (CollectionUtils.isEmpty(bugIds)) {
            return;
        }
        List<RtTaskEventsDO> pendingList = taskEventsRepository.lambdaQuery()
                .in(RtTaskEventsDO::getPingcodeBugId, bugIds)
                .eq(RtTaskEventsDO::getDataJobSyncStatus, 0)
                .list();
        if (pendingList.isEmpty()) {
            return;
        }
        log.info("retryPendingL4DataSync: 待重试记录 count={}", pendingList.size());
        for (RtTaskEventsDO event : pendingList) {
            try {
                log.info("retryPendingL4DataSync: 重试创建任务 pingcodeBugId={}, eventId={}", event.getPingcodeBugId(), event.getId());
                createJobForEvent(event);
            } catch (Exception e) {
                log.error("retryPendingL4DataSync: 重试失败 pingcodeBugId={}, eventId={}, e={}", event.getPingcodeBugId(), event.getId(), e.getMessage(), e);
            }
        }
    }

    /**
     * 根据 PingCode 编号（identifier）手动重试：查询 PingCode 最新数据，更新或创建 rt_task_events 并强制下发切片任务。
     * <p>
     * 场景一：rt_task_events 中已存在该工作项 → 更新事件信息，强制重新下发
     * 场景二：rt_task_events 中不存在 → 从 PingCode 拉取数据创建新事件并下发
     * <p>
     * 与 savePingCodeWebhook 的区别：无论事件是否已同步，都会强制下发新的 data_job_req。
     */
    public String retryByIdentifiers(List<String> identifiers) {
        List<String> projectIds = pingCodeProperties.getProjectIds();
        if (projectIds.isEmpty()) {
            return "未配置 PingCode 项目 ID，跳过";
        }
        String joinedProjectIds = String.join(",", projectIds);
        int successCount = 0;
        int failCount = 0;
        StringBuilder detail = new StringBuilder();

        for (String identifier : identifiers) {
            try {
                PingCodeWebhookReq req = fetchWorkItemByIdentifier(identifier, joinedProjectIds);
                if (req == null) {
                    log.warn("retryByIdentifiers: PingCode 未查询到工作项 identifier={}", identifier);
                    detail.append(identifier).append("(未查到); ");
                    failCount++;
                    continue;
                }
                // 先走 savePingCodeWebhook 处理事件创建/更新
                savePingCodeWebhook(req);
                // savePingCodeWebhook 在事件已存在且参数未变且已同步时会跳过下发，手动重试需要强制下发
                forceRetryDispatch(req.getId(), req.getIdentifier());
                log.info("retryByIdentifiers: 处理成功 identifier={}", identifier);
                detail.append(identifier).append("(成功); ");
                successCount++;
            } catch (Exception e) {
                log.error("retryByIdentifiers: 处理失败 identifier={}, e={}", identifier, e.getMessage(), e);
                detail.append(identifier).append("(失败: ").append(e.getMessage()).append("); ");
                failCount++;
            }
        }
        String summary = String.format("总计: %d, 成功: %d, 失败: %d. 详情: %s",
                identifiers.size(), successCount, failCount, detail);
        log.info("retryByIdentifiers: {}", summary);
        return summary;
    }

    /**
     * 强制重试下发：savePingCodeWebhook 在事件已同步时会跳过 createJobForEvent，
     * 此方法检测该情况，通过 applyPingCodeChangeEvent 作废旧作业链并重新下发。
     */
    private void forceRetryDispatch(String pingcodeBugId, String identifier) {
        RtTaskEventsDO event = findByPingCodeIssueCompat(pingcodeBugId, identifier).orElse(null);
        if (event != null && Objects.equals(event.getDataJobSyncStatus(), DATA_JOB_SYNCED)) {
            log.info("forceRetryDispatch: 事件已同步，作废旧作业链并强制重新下发 eventId={}, pingcodeBugId={}",
                    event.getId(), event.getPingcodeBugId());
            applyPingCodeChangeEvent(event, event.getEventTitle(), event.getVin(), event.getEventTime(), event.getBugLevel());
        }
    }

    /**
     * 通过 identifier（编号）查询 PingCode 工作项并转换为 PingCodeWebhookReq。
     */
    private PingCodeWebhookReq fetchWorkItemByIdentifier(String identifier, String joinedProjectIds) {
        try {
            PingCodePageResult<PingCodeWorkItemResp> page = pingCodeFeignClient.listWorkItems(
                    joinedProjectIds, identifier, 0, 10);
            if (page == null || page.getValues() == null || page.getValues().isEmpty()) {
                return null;
            }
            // 精确匹配 identifier
            PingCodeWorkItemResp workItem = page.getValues().stream()
                    .filter(item -> identifier.equals(item.getIdentifier()))
                    .findFirst()
                    .orElse(page.getValues().get(0));

            PingCodeWebhookReq req = new PingCodeWebhookReq();
            req.setId(workItem.getId());
            req.setIdentifier(workItem.getIdentifier());
            req.setTitle(workItem.getTitle());
            if (workItem.getProject() != null) {
                PingCodeWebhookReq.Project project = new PingCodeWebhookReq.Project();
                project.setId(workItem.getProject().getId());
                project.setName(workItem.getProject().getName());
                req.setProject(project);
            }
            req.setProperties(workItem.getProperties());
            return req;
        } catch (Exception e) {
            log.warn("fetchWorkItemByIdentifier: 查询 PingCode 失败 identifier={}, e={}", identifier, e.getMessage());
            return null;
        }
    }

    // ==================== PingCode 工作项更新/创建 ====================

    /**
     * 更新或创建 PingCode 工作项。
     * <p>
     * createNew=false: 更新源工作项的问题发生时间（含偏差）
     * createNew=true: 复制源工作项属性（不含数据地址），更新问题发生时间，创建新工作项并返回新编号
     */
    public AutoSlicePingCodeRespVO updateOrCreatePingCode(String identifier, Long issueTime, Integer timeDeviationSeconds, Boolean createNew) {
        List<String> projectIds = pingCodeProperties.getProjectIds();
        if (projectIds.isEmpty()) {
            throw new IllegalStateException("未配置 PingCode 项目 ID");
        }
        String joinedProjectIds = String.join(",", projectIds);
        PingCodeWorkItemResp sourceItem = fetchRawWorkItemByIdentifier(identifier, joinedProjectIds);
        if (sourceItem == null) {
            throw new IllegalArgumentException("PingCode 未查询到工作项 identifier=" + identifier);
        }

        AutoSlicePingCodeRespVO resp = new AutoSlicePingCodeRespVO();
        resp.setSourceIdentifier(sourceItem.getIdentifier());

        // 解析有效问题发生时间：优先传入值，否则从源工作项读取
        Long effectiveIssueTime = issueTime;
        if (effectiveIssueTime == null) {
            effectiveIssueTime = extractIssueTimeFromSource(sourceItem);
        }

        if (Boolean.TRUE.equals(createNew)) {
            // 复制属性，排除数据地址和 workload
            Map<String, Object> newProperties = new HashMap<>(
                    Optional.ofNullable(sourceItem.getProperties()).orElse(Collections.emptyMap()));
            String projectId = sourceItem.getProject() != null ? sourceItem.getProject().getId() : null;
            String dataAddressKey = pingCodeProperties.getDataAddressPropertyKey(projectId);
            if (dataAddressKey != null) {
                newProperties.remove(dataAddressKey);
            }
            newProperties.remove("workload");
            // 设置问题发生时间（传入值覆盖 / 源值叠加偏差 / 源值原样保留）
            if (effectiveIssueTime != null) {
                newProperties.put(PingCodeUtils.ISSUE_TIME_PROPERTY_KEY,
                        buildIssueTimeProperty(effectiveIssueTime, timeDeviationSeconds));
            }
            // 创建新工作项
            WorkItemReq createReq = new WorkItemReq();
            createReq.setProjectId(projectId);
            createReq.setTypeId(sourceItem.getType());
            createReq.setTitle(buildDuplicateTitle(sourceItem.getTitle(), effectiveIssueTime, timeDeviationSeconds));
            if (sourceItem.getAssignee() != null) {
                createReq.setAssigneeId(sourceItem.getAssignee().getId());
            }
            createReq.setProperties(newProperties);
            ProjectWorkItemResp created = pingCodeFeignClient.createWorkItem(createReq);
            resp.setNewIdentifier(created.getIdentifier());
            resp.setMessage("创建新工作项成功，新编号: " + created.getIdentifier());
            log.info("updateOrCreatePingCode: 创建新工作项 source={}, new={}", sourceItem.getIdentifier(), created.getIdentifier());
        } else {
            // 仅更新问题发生时间
            if (effectiveIssueTime == null) {
                resp.setMessage("源工作项无问题发生时间且未传入，无需更新");
                return resp;
            }
            Map<String, Object> updateProperties = new HashMap<>();
            updateProperties.put(PingCodeUtils.ISSUE_TIME_PROPERTY_KEY,
                    buildIssueTimeProperty(effectiveIssueTime, timeDeviationSeconds));
            WorkItemReq updateReq = new WorkItemReq();
            updateReq.setId(sourceItem.getId());
            updateReq.setProperties(updateProperties);
            pingCodeFeignClient.patchWorkItem(sourceItem.getId(), updateReq);
            resp.setMessage("更新问题发生时间成功");
            log.info("updateOrCreatePingCode: 更新问题发生时间 identifier={}, issueTime={}, deviation={}s",
                    identifier, effectiveIssueTime, timeDeviationSeconds);
        }
        return resp;
    }

    /**
     * 构建副本标题：替换标题中的时间戳为最新时间，并追加 [duplicate]
     */
    private String buildDuplicateTitle(String originalTitle, Long effectiveIssueTime, Integer deviationSeconds) {
        String title = originalTitle != null ? originalTitle : "";
        if (effectiveIssueTime != null) {
            long epochSecond = effectiveIssueTime;
            if (deviationSeconds != null && deviationSeconds != 0) {
                epochSecond += deviationSeconds;
            }
            LocalDateTime ldt = LocalDateTime.ofInstant(
                    Instant.ofEpochSecond(epochSecond), ZoneId.systemDefault());
            String newTimestamp = ldt.format(DateTimeFormatter.ofPattern("yyyyMMdd_HHmmss")) + "_";
            title = title.replaceAll("\\d{8}_\\d{6}_", newTimestamp);
        }
        return title + " [duplicate]";
    }

    /**
     * 通过 identifier 查询 PingCode 原始工作项（返回完整 PingCodeWorkItemResp）
     */
    private PingCodeWorkItemResp fetchRawWorkItemByIdentifier(String identifier, String joinedProjectIds) {
        PingCodePageResult<PingCodeWorkItemResp> page = pingCodeFeignClient.listWorkItems(
                joinedProjectIds, identifier, 0, 10);
        if (page == null || page.getValues() == null || page.getValues().isEmpty()) {
            return null;
        }
        return page.getValues().stream()
                .filter(item -> identifier.equals(item.getIdentifier()))
                .findFirst()
                .orElse(page.getValues().get(0));
    }

    /**
     * 从源工作项属性中提取问题发生时间的秒级时间戳
     */
    @SuppressWarnings("unchecked")
    private Long extractIssueTimeFromSource(PingCodeWorkItemResp sourceItem) {
        Map<String, Object> properties = sourceItem.getProperties();
        if (properties == null) {
            return null;
        }
        Object timeObj = properties.get(PingCodeUtils.ISSUE_TIME_PROPERTY_KEY);
        if (timeObj instanceof Map) {
            Object date = ((Map<String, Object>) timeObj).get("date");
            if (date instanceof Number) {
                return ((Number) date).longValue();
            }
        } else if (timeObj instanceof Number) {
            return ((Number) timeObj).longValue();
        }
        return null;
    }

    /**
     * 构建问题发生时间属性值 { "date": unixTimestamp, "with_time": 1 }
     */
    private Map<String, Object> buildIssueTimeProperty(Long issueTime, Integer deviationSeconds) {
        long epochSecond = issueTime;
        if (deviationSeconds != null && deviationSeconds != 0) {
            epochSecond += deviationSeconds;
        }
        Map<String, Object> timeValue = new HashMap<>();
        timeValue.put("date", epochSecond);
        timeValue.put("with_time", 1);
        return timeValue;
    }

    /**
     * 查询最近 7 天内有 pingcodeBugId 的事件记录
     */
    public List<RtTaskEventsDO> findSyncedPingCodeEvents() {
        LocalDateTime since = LocalDateTime.now().minusDays(7);
        Date sinceDate = Date.from(since.atZone(ZoneId.systemDefault()).toInstant());
        return taskEventsRepository.lambdaQuery()
                .isNotNull(RtTaskEventsDO::getPingcodeBugId)
                .ge(RtTaskEventsDO::getCreateTime, sinceDate)
                .list();
    }

    /**
     * 查询指定 PingCode 工作项对应的事件记录。
     */
    public List<RtTaskEventsDO> findEventsByBugIds(Collection<String> pingcodeBugIds) {
        if (CollectionUtils.isEmpty(pingcodeBugIds)) {
            return Collections.emptyList();
        }
        return taskEventsRepository.lambdaQuery()
                .in(RtTaskEventsDO::getPingcodeBugId, pingcodeBugIds)
                .eq(RtTaskEventsDO::getStatus, NORMAL_STATUS)
                .list();
    }

    /**
     * PingCode 来源 tui 被取消：仅取消作业链，不重建。
     */
    public void cancelTuiRemovedEvent(RtTaskEventsDO event) {
        String causeCode = StatusCause.PINGCODE_TUI_REMOVED.getCode();
        String causeMsg = StatusCause.PINGCODE_TUI_REMOVED.getDesc() + "（eventId=" + event.getId() + "）";
        log.info("cancelTuiRemovedEvent: tui已取消，终止作业链 eventId={}, pingcodeBugId={}", event.getId(), event.getPingcodeBugId());
        invalidateEventJobChain(event.getId(), causeCode, causeMsg);
        taskEventsRepository.lambdaUpdate()
                .set(RtTaskEventsDO::getDataJobSyncStatus, 0)
                .eq(RtTaskEventsDO::getId, event.getId())
                .update();
    }

    /**
     * PingCode 工作项被删除：取消该事件名下未完成的作业链，已完成的保持不变。
     * <p>
     * 未完成指 INIT/WAIT/PROGRESS/FAIL/UNKNOWN 的 req 及其非终态 job；FAIL 也需取消，
     * 否则在线原始数据到达时失败任务会被重新下发（triggerDispatchByOnlineRawData）。
     * 不做重建，但重置 dataJobSyncStatus，工作项若被恢复则同步会重新拉起作业链。
     * <p>
     * reqJobId 按事件当前车号精确匹配：车号变更走 applyPingCodeChangeEvent 时会先作废旧链再按新车号重建，
     * 因此未完成的链必与当前车号一致；车号为空则从未创建过作业链。
     */
    public void cancelDeletedPingCodeEvent(RtTaskEventsDO event) {
        if (!StringUtils.hasText(event.getVin())) {
            log.info("cancelDeletedPingCodeEvent: 工作项已删除且无车号，无作业链需取消 eventId={}, pingcodeBugId={}",
                    event.getId(), event.getPingcodeBugId());
            return;
        }
        String causeCode = StatusCause.PINGCODE_WORK_ITEM_DELETED.getCode();
        String causeMsg = StatusCause.PINGCODE_WORK_ITEM_DELETED.getDesc() + "（eventId=" + event.getId() + "）";
        String reqJobId = DataJobCreateRequestFactory.roadTestTaskEventReqId(event.getId(), event.getVin());
        int cancelledReqs = dataJobReqRepository.cancelUnfinishedReqsByReqJobId(reqJobId, causeCode, causeMsg);
        int cancelledJobs = dataJobRepository.cancelActiveJobsByReqJobId(reqJobId, causeCode, causeMsg);
        if (!Objects.equals(event.getDataJobSyncStatus(), 0)) {
            taskEventsRepository.lambdaUpdate()
                    .set(RtTaskEventsDO::getDataJobSyncStatus, 0)
                    .eq(RtTaskEventsDO::getId, event.getId())
                    .update();
        }
        log.info("cancelDeletedPingCodeEvent: 工作项已删除 eventId={}, reqJobId={}, cancelledReqs={}, cancelledJobs={}", event.getId(), reqJobId, cancelledReqs, cancelledJobs);
    }

    /**
     * 为问题事件创建数据作业。
     */
    private void createJobForEvent(RtTaskEventsDO event) {
        if (event.getId() == null || !StringUtils.hasText(event.getVin()) || event.getEventTime() == null) {
            log.warn("createJobForEvent: vin is empty, eventId={}, skip", event.getId());
            return;
        }
        Date eventTime = event.getEventTime();
        String reqJobId = DataJobCreateRequestFactory.roadTestTaskEventReqId(event.getId(), event.getVin());

        LocalDate day = eventTime.toInstant().atZone(ZoneId.systemDefault()).toLocalDate();
        String eventTimeText = DateUtil.format(eventTime, "yyyy-MM-dd HH:mm:ss");
        Date eventStartTime = new Date(eventTime.getTime() - 60 * 1000);
        Date eventEndTime = new Date(eventTime.getTime() + 60 * 1000);

        TimeSliceParam.TimeSliceEvent timeSliceEvent = TimeSliceParam.TimeSliceEvent.builder()
                .eventId(event.getId().toString())
                .eventStartTime(eventStartTime)
                .eventEndTime(eventEndTime)
                .eventTime(eventTimeText)
                .eventNo(event.getIssueKey())
                .bugLevel(event.getBugLevel())
                .build();

        TimeSliceParam param = new TimeSliceParam();
        param.setEvents(Collections.singletonList(timeSliceEvent));

        DataJobCreateRequest request = new DataJobCreateRequest();
        request.setReqJobId(reqJobId);
        // 根据 event 的 source 设置 reqJobOrigin，默认为 Event
        String reqJobOrigin = StringUtils.hasText(event.getSource())
                ? event.getSource()
                : ReqJobOrigin.Event.getCode();
        request.setReqJobOrigin(reqJobOrigin);
        request.setJobName(event.getEventTitle());
        request.setSceneType(SceneType.TIME_SLICE.getCode());
        request.setRawDataCarType(RawDataCarType.NAME.getCode());
        request.setRawDataCarId(event.getVin());
        request.setRawDataDay(day);
        request.setParam(param);
        request.setReqModify(false);

        log.info("createJobForEvent: eventId={}, reqJobId={}, vin={}, eventTime={}, source={}, bugLevel={}",
                event.getId(), reqJobId, event.getVin(), event.getEventTime(), event.getSource(), event.getBugLevel());
        DataJobCreateResponse response = dataJobService.createJob(request);
        if (response.getReqJobId() != null && reqJobId.equals(response.getReqJobId())) {
            event.setDataJobSyncStatus(DATA_JOB_SYNCED);
            taskEventsRepository.updateById(event);
            log.info("createJobForEvent: sync success, eventId={}, reqJobId={}", event.getId(), reqJobId);
        }
    }

    /**
     * 定时任务：扫描已绑定 PingCode 问题但未绑定数据地址的记录，并回填 PingCode 数据地址。
     */
    public void pingcodeBugIdUpdateJob() {
        long current = 1;
        LocalDateTime updateTimeAfter = LocalDateTime.now().minusHours(BUG_ID_UPDATE_LOOKBACK_HOURS);
        while (true) {
            RtTaskEventsQuery query = RtTaskEventsQuery.builder()
                    .dataStatus(DataStatusEnum.ASSOCIATION_COMPLETED.getValue())
                    .withoutDataAddress(true)
                    .updateTimeAfter(updateTimeAfter)
                    .hasPingcodeBugId(true)
                    .build();
            Page<RtTaskEventsDO> page = taskEventsRepository.selectPage(query, Page.of(current, DEFAULT_PAGE_SIZE));
            List<RtTaskEventsDO> records = page.getRecords();
            if (CollectionUtils.isEmpty(records)) {
                log.info("pingcodeBugIdUpdateJob: 没有需要绑定的问题记录");
                break;
            }
            log.info("pingcodeBugIdUpdateJob: 查询到待绑定记录 count={}, page={}", records.size(), current);
            for (RtTaskEventsDO record : records) {
                updatePingCodeDataAddress(record);
            }
            if (records.size() < DEFAULT_PAGE_SIZE) {
                break;
            }
            current++;
        }
    }

    private boolean updatePingCodeDataAddress(RtTaskEventsDO event) {
        if (!StringUtils.hasText(event.getVin())) {
            log.warn("pingcodeBugIdUpdateJob: carId为空，跳过 eventId={}", event.getId());
            return false;
        }
        Optional<SceneDataAddressBundle> sceneData = querySceneDataAddress(event);
        if (sceneData.isEmpty()) {
            log.warn("pingcodeBugIdUpdateJob: 未查询到场景数据，跳过 eventId={}", event.getId());
            return false;
        }
        SceneDataAddressBundle bundle = sceneData.get();
        if (bundle.getAlg() == null || !bundle.getAlg().hasDownloadAddress() || bundle.getPnc() == null || !bundle.getPnc().hasDownloadAddress()) {
            log.warn("pingcodeBugIdUpdateJob: ALG/PNC 数据地址不完整，跳过 eventId={}", event.getId());
            return false;
        }
        try {
            String propertyKey = pingCodeProperties.getDataAddressPropertyKey(event.getProjectId());
            ProjectWorkItemResp workItem = pingCodeFeignClient.getWorkItem(event.getPingcodeBugId());
            String existingValue = Optional.ofNullable(workItem)
                    .map(ProjectWorkItemResp::getProperties)
                    .map(properties -> properties.get(propertyKey))
                    .map(String::valueOf)
                    .orElse("");
            if (containsAllBosAddresses(existingValue, bundle)) {
                log.info("pingcodeBugIdUpdateJob: 数据地址已包含全部BOS地址，跳过 pingcodeBugId={}", event.getPingcodeBugId());
                updateEventDataAddress(event.getId(), bundle.getAlg().getDataAddress());
                return true;
            }

            String value = buildDataAddressHtml(existingValue, bundle);
            WorkItemReq req = buildWorkItemUpdateReq(event.getPingcodeBugId(), propertyKey, value, workItem);
            ProjectWorkItemResp updated = patchWorkItemWithRollbackFallback(event.getPingcodeBugId(), req);
            Object updatedValue = Optional.ofNullable(updated)
                    .map(ProjectWorkItemResp::getProperties)
                    .map(properties -> properties.get(propertyKey))
                    .orElse(null);
            if (updatedValue != null && updatedValue.toString().contains(bundle.getAlg().getFileName())) {
                updateEventDataAddress(event.getId(), bundle.getAlg().getDataAddress());
                log.info("pingcodeBugIdUpdateJob: 回填dataAddress成功 eventId={}", event.getId());
                return true;
            }
        } catch (Exception e) {
            log.error("pingcodeBugIdUpdateJob: 更新PingCode数据地址失败 pingcodeBugId={}, e={}", event.getPingcodeBugId(), e.getMessage(), e);
            if (e.getMessage() != null && e.getMessage().contains("工作项资源不存在")) {
                updateEventDataAddress(event.getId(), bundle.getAlg().getDataAddress());
                log.warn("pingcodeBugIdUpdateJob: PingCode工作项不存在，回填dataAddress停止重试 eventId={}, pingcodeBugId={}", event.getId(), event.getPingcodeBugId());
                return true;
            }
        }
        return false;
    }

    private void updateEventDataAddress(Long eventId, String dataAddress) {
        taskEventsRepository.lambdaUpdate()
                .set(RtTaskEventsDO::getDataAddress, dataAddress)
                .eq(RtTaskEventsDO::getId, eventId)
                .update();
    }

    private ProjectWorkItemResp patchWorkItemWithRollbackFallback(String workItemId, WorkItemReq req) {
        try {
            return pingCodeFeignClient.patchWorkItem(workItemId, req);
        } catch (Exception patchEx) {
            log.warn("pingcodeBugIdUpdateJob: patch工作项失败，降级重试仅更新数据地址 workItemId={}, e={}", workItemId, patchEx.getMessage());
            WorkItemReq fallbackReq = new WorkItemReq();
            fallbackReq.setId(workItemId);
            fallbackReq.setProperties(req.getProperties());
            return pingCodeFeignClient.patchWorkItem(workItemId, fallbackReq);
        }
    }

    private Optional<SceneDataAddressBundle> querySceneDataAddress(RtTaskEventsDO event) {
        String reqJobId = DataJobCreateRequestFactory.roadTestTaskEventReqId(event.getId(), event.getVin());
        List<DataSceneIndexDO> sceneIndexList = dataSceneIndexRepository.lambdaQuery()
                .eq(DataSceneIndexDO::getReqJobId, reqJobId)
                .eq(DataSceneIndexDO::getStatus, BizConstant.DataSceneIndex.Status_Download)
                .orderByDesc(DataSceneIndexDO::getUpdateTime, DataSceneIndexDO::getCreateTime, DataSceneIndexDO::getId)
                .list();
        if (CollectionUtils.isEmpty(sceneIndexList)) {
            log.warn("pingcodeBugIdUpdateJob: 未查询到可下载场景数据 reqJobId={}, eventId={}", reqJobId, event.getId());
            return Optional.empty();
        }

        Map<String, SceneDataAddress> addressMap = new HashMap<>();
        int bagChecked = 0;
        for (DataSceneIndexDO index : sceneIndexList) {
            if (isBagData(index) && bagChecked++ >= 2) {
                continue;
            }
            String category = resolveSceneDataCategory(index);
            if (category == null || addressMap.containsKey(category)) {
                continue;
            }
            SceneDataAddress address = buildSceneDataAddress(index);
            if (address.hasDownloadAddress()) {
                addressMap.put(category, address);
            }
        }
        if (addressMap.isEmpty()) {
            log.warn("pingcodeBugIdUpdateJob: 场景数据缺少下载地址 reqJobId={}, eventId={}", reqJobId, event.getId());
            return Optional.empty();
        }
        return Optional.of(SceneDataAddressBundle.builder()
                .alg(addressMap.get(SCENE_DATA_ALG))
                .pnc(addressMap.get(SCENE_DATA_PNC))
                .can(addressMap.get(SCENE_DATA_CAN))
                .log(addressMap.get(SCENE_DATA_LOG))
                .build());
    }

    private boolean isBagData(DataSceneIndexDO index) {
        return "bag".equalsIgnoreCase(Optional.ofNullable(index.getDataType()).orElse(""));
    }

    private SceneDataAddress buildSceneDataAddress(DataSceneIndexDO index) {
        String bosAddress = index.getDataOssUrl();
        String dataAddress = generatePresignedUrl(bosAddress);
        if (dataAddress == null) {
            dataAddress = firstText(index.getDataOssKey(), index.getLocation());
        }
        return SceneDataAddress.builder()
                .dataAddress(dataAddress)
                .bosAddress(bosAddress)
                .fileName(buildSceneDataFileName(index))
                .build();
    }

    /**
     * 基于 BOS 路径生成预签名下载链接（长期有效）
     */
    private String generatePresignedUrl(String bosPath) {
        if (!StringUtils.hasText(bosPath)) {
            return null;
        }
        try {
            com.baidubce.services.bos.BosClient client = bosUtil.getClient();
            String withoutPrefix;
            if (bosPath.startsWith("bos://")) {
                withoutPrefix = bosPath.substring("bos://".length());
            } else if (bosPath.startsWith("bos:/")) {
                withoutPrefix = bosPath.substring("bos:/".length());
            } else {
                return null;
            }
            int slashIndex = withoutPrefix.indexOf('/');
            if (slashIndex <= 0) {
                return null;
            }
            String bucketName = withoutPrefix.substring(0, slashIndex);
            String objectKey = withoutPrefix.substring(slashIndex + 1);
            return client.generatePresignedUrl(bucketName, objectKey, -1).toString();
        } catch (Exception e) {
            log.warn("[generatePresignedUrl][bosPath={} 生成预签名URL失败: {}]", bosPath, e.getMessage());
            return null;
        }
    }

    private String buildSceneDataFileName(DataSceneIndexDO index) {
        String dataName = index.getDataName();
        String dataExt = index.getDataExt();
        if (!StringUtils.hasText(dataName)) {
            return dataExt;
        }
        if (!StringUtils.hasText(dataExt) || dataName.endsWith("." + dataExt) || dataName.endsWith(dataExt)) {
            return dataName;
        }
        return dataName + "." + dataExt;
    }

    private String resolveSceneDataCategory(DataSceneIndexDO index) {
        String dataType = Optional.ofNullable(index.getDataType()).orElse("").toLowerCase(Locale.ROOT);
        String dataName = Optional.ofNullable(index.getDataName()).orElse("").toLowerCase(Locale.ROOT);
        if ("bag".equals(dataType) || "ebag".equals(dataType)) {
            if (dataName.contains("alg")) {
                return SCENE_DATA_ALG;
            }
            if (dataName.contains("pnc")) {
                return SCENE_DATA_PNC;
            }
            return null;
        }
        String text = String.join(" ",
                dataType,
                dataName,
                Optional.ofNullable(index.getDataExt()).orElse(""),
                Optional.ofNullable(index.getDataOssKey()).orElse(""),
                Optional.ofNullable(index.getDataOssUrl()).orElse(""),
                Optional.ofNullable(index.getLocation()).orElse("")
        ).toLowerCase(Locale.ROOT);
        if (text.contains("can")) {
            return SCENE_DATA_CAN;
        }
        if (text.contains("log")) {
            return SCENE_DATA_LOG;
        }
        return null;
    }

    private String firstText(String... values) {
        for (String value : values) {
            if (StringUtils.hasText(value)) {
                return value;
            }
        }
        return null;
    }

    private WorkItemReq buildWorkItemUpdateReq(String workItemId, String propertyKey, String value, ProjectWorkItemResp workItem) {
        WorkItemReq req = new WorkItemReq();
        req.setId(workItemId);
        Map<String, Object> properties = new HashMap<>();
        properties.put(propertyKey, value);
        req.setProperties(properties);
        if (isDataSliceState(workItem)) {
            fillRollbackStateAndAssignee(workItemId, workItem, req);
        }
        log.info("pingcodeBugIdUpdateJob: 构建工作项更新请求 {}", req);
        return req;
    }

    private boolean isDataSliceState(ProjectWorkItemResp workItem) {
        return Optional.ofNullable(workItem)
                .map(ProjectWorkItemResp::getState)
                .map(ProjectWorkItemResp.State::getName)
                .filter("数据切片"::equals)
                .isPresent();
    }

    private void fillRollbackStateAndAssignee(String workItemId, ProjectWorkItemResp workItem, WorkItemReq req) {
        try {
            PingCodeResult<List<TransitionHistoryResp>> result = pingCodeFeignClient.getTransitionHistories(workItemId, 0, 50);
            List<TransitionHistoryResp> histories = Optional.ofNullable(result).map(PingCodeResult::unwrap).orElse(Collections.emptyList());
            String currentAssigneeId = Optional.ofNullable(workItem.getAssignee()).map(ProjectWorkItemResp.Assignee::getId).orElse(null);
            String selectedAssigneeId = null;
            String fromStateId = null;
            List<TransitionHistoryResp> toSliceHistories = histories.stream()
                    .filter(history -> "未解决".equals(stateName(history.getFromState()))
                            && "数据切片".equals(stateName(history.getToState())))
                    .sorted((a, b) -> Long.compare(Optional.ofNullable(b.getCreatedAt()).orElse(0L),
                            Optional.ofNullable(a.getCreatedAt()).orElse(0L)))
                    .toList();
            for (TransitionHistoryResp history : toSliceHistories) {
                String modifierId = Optional.ofNullable(history.getCreatedBy()).map(TransitionHistoryResp.User::getId).orElse(null);
                if (!StringUtils.hasText(modifierId)) {
                    continue;
                }
                if (!modifierId.equals(currentAssigneeId)) {
                    selectedAssigneeId = modifierId;
                    fromStateId = Optional.ofNullable(history.getFromState()).map(TransitionHistoryResp.State::getId).orElse(null);
                    break;
                }
                selectedAssigneeId = modifierId;
                fromStateId = Optional.ofNullable(history.getFromState()).map(TransitionHistoryResp.State::getId).orElse(null);
            }
            if (StringUtils.hasText(selectedAssigneeId)) {
                req.setStateId(fromStateId);
                req.setAssigneeId(selectedAssigneeId);
                log.info("pingcodeBugIdUpdateJob: 状态从数据切片回退为未解决，currentAssigneeId={}, selectedAssigneeId={}, workItemId={}", currentAssigneeId, selectedAssigneeId, workItemId);
            } else {
                log.info("pingcodeBugIdUpdateJob: 未找到数据切片流转历史 {}", result);
            }
        } catch (Exception e) {
            log.error("pingcodeBugIdUpdateJob: 查询流转历史失败 workItemId={}, e={}", workItemId, e.getMessage(), e);
        }
    }

    private String stateName(TransitionHistoryResp.State state) {
        return Optional.ofNullable(state).map(TransitionHistoryResp.State::getName).orElse(null);
    }

    private boolean containsAllBosAddresses(String existingValue, SceneDataAddressBundle bundle) {
        return containsBosAddress(existingValue, bundle.getAlg())
                && containsBosAddress(existingValue, bundle.getPnc())
                && containsBosAddress(existingValue, bundle.getCan())
                && containsBosAddress(existingValue, bundle.getLog());
    }

    private boolean containsBosAddress(String existingValue, SceneDataAddress address) {
        if (address == null || !StringUtils.hasText(address.getBosAddress())) {
            return true;
        }
        return Optional.ofNullable(existingValue).orElse("").contains(address.getBosAddress());
    }

    private String buildDataAddressHtml(String existingValue, SceneDataAddressBundle bundle) {
        Map<String, List<String>> visualizationHtmlMap = extractVisualizationHtml(existingValue);
        StringBuilder value = new StringBuilder();
        appendAddressHtml(value, "ALG", bundle.getAlg(), visualizationHtmlMap);
        appendAddressHtml(value, "PNC", bundle.getPnc(), visualizationHtmlMap);
        appendAddressHtml(value, "CAN", bundle.getCan(), visualizationHtmlMap);
        appendAddressHtml(value, "LOG", bundle.getLog(), visualizationHtmlMap);
        // 保留非模块段内容（如 trigger ebag 等）
        String preservedContent = stripModuleSections(existingValue);
        if (StringUtils.hasText(preservedContent)) {
            value.append(preservedContent);
        }
        return value.toString();
    }

    private Map<String, List<String>> extractVisualizationHtml(String existingValue) {
        if (!StringUtils.hasText(existingValue)) {
            return Collections.emptyMap();
        }
        Map<String, List<String>> result = new HashMap<>();
        List<String> algViz = extractVisualizationHtml(existingValue, SCENE_DATA_ALG);
        if (!algViz.isEmpty()) result.put(SCENE_DATA_ALG, algViz);
        List<String> pncViz = extractVisualizationHtml(existingValue, SCENE_DATA_PNC);
        if (!pncViz.isEmpty()) result.put(SCENE_DATA_PNC, pncViz);
        List<String> canViz = extractVisualizationHtml(existingValue, SCENE_DATA_CAN);
        if (!canViz.isEmpty()) result.put(SCENE_DATA_CAN, canViz);
        List<String> logViz = extractVisualizationHtml(existingValue, SCENE_DATA_LOG);
        if (!logViz.isEmpty()) result.put(SCENE_DATA_LOG, logViz);
        return result;
    }

    /**
     * 从指定模块段中提取所有可视化链接（一个模块段内可能有多个）。
     */
    private List<String> extractVisualizationHtml(String existingValue, String label) {
        // 兼容有/无 <p><b> 前缀的模块段格式
        Pattern sectionPattern = Pattern.compile(
                "(?:<p><b>)?\\[" + Pattern.quote(label) + "\\].*?(?=(?:<p><b>)?\\[[A-Z]+\\]|$)",
                Pattern.DOTALL);
        Matcher sectionMatcher = sectionPattern.matcher(existingValue);
        if (!sectionMatcher.find()) {
            return Collections.emptyList();
        }
        Matcher visualizationMatcher = Pattern.compile("<p>可视化：.*?</p>", Pattern.DOTALL).matcher(sectionMatcher.group());
        List<String> result = new ArrayList<>();
        while (visualizationMatcher.find()) {
            result.add(visualizationMatcher.group());
        }
        return result;
    }

    /**
     * 从现有 HTML 中剥离已知模块段（ALG/PNC/CAN/LOG），保留其余内容（如 trigger ebag）。
     */
    private String stripModuleSections(String existingValue) {
        if (!StringUtils.hasText(existingValue)) {
            return "";
        }
        String result = existingValue;
        for (String label : new String[]{SCENE_DATA_ALG, SCENE_DATA_PNC, SCENE_DATA_CAN, SCENE_DATA_LOG}) {
            // 兼容有/无 <p><b> 前缀的模块段格式，开启 DOTALL 以跨行匹配
            Pattern sectionPattern = Pattern.compile(
                    "(?:<p><b>)?\\[" + Pattern.quote(label) + "\\].*?(?=(?:<p><b>)?\\[[A-Z]+\\]|$)",
                    Pattern.DOTALL);
            result = sectionPattern.matcher(result).replaceAll("");
        }
        return result;
    }

    private void appendAddressHtml(StringBuilder value, String label, SceneDataAddress address, Map<String, List<String>> visualizationHtmlMap) {
        if (address == null || !address.hasDownloadAddress()) {
            return;
        }
        String bosAddress = StringUtils.hasText(address.getBosAddress()) ? address.getBosAddress() : address.getDataAddress();
        value.append("<p><b>[" ).append(label).append("]<br></b> ").append(bosAddress).append("</p>")
                .append("<p>点击下载：<a href=\"").append(address.getDataAddress()).append("\">")
                .append(address.getFileName()).append("</a></p>");
        List<String> visualizationHtmls = visualizationHtmlMap.get(label);
        if (visualizationHtmls != null) {
            for (String visualizationHtml : visualizationHtmls) {
                value.append(visualizationHtml);
            }
        }
    }

    /**
     * 数据作业结果回调处理。原 roadrecon-platform HTTP 回调现在在单体内直接调用。
     */
    public boolean onNotiyReqJobResult(DataJobReqDO reqDO) {
        log.info("onNotiyReqJobResult: {}, {}", reqDO.getReqJobId(), reqDO.getStatus());
        DataJobCreateRequestFactory.RtEventReqId rtEventReqId = DataJobCreateRequestFactory.roadTestTaskEventReqIdGet(reqDO.getReqJobId());
        if (rtEventReqId == null || rtEventReqId.getEventId() == null) {
            log.warn("onNotiyReqJobResult: invalid reqJobId={}", reqDO.getReqJobId());
            return false;
        }
        RtTaskEventsDO event = taskEventsRepository.getById(rtEventReqId.getEventId());
        if (event == null) {
            log.warn("onNotiyReqJobResult: event not found, eventId={}, reqJobId={}", rtEventReqId.getEventId(), reqDO.getReqJobId());
            return false;
        }

        if (reqJobCancel(reqDO.getStatus())) {
            log.info("onNotiyReqJobResult: reqJob已取消，跳过回写 reqJobId={}", reqDO.getReqJobId());
            return true;
        }
        // 防陈旧结果：同一 reqJobId 下，仅当本 req 为最新非取消 req 时才处理
        // （车号/时间变更后旧 req 已取消重建，其迟到结果不得覆盖新链状态）
        DataJobReqDO latestReq = dataJobReqRepository.lambdaQuery()
                .eq(DataJobReqDO::getReqJobId, reqDO.getReqJobId())
                .ne(DataJobReqDO::getStatus, BizConstant.DataJobReq.STATUS_CANCEL)
                .orderByDesc(DataJobReqDO::getId)
                .last("limit 1")
                .one();
        if (latestReq == null || !latestReq.getId().equals(reqDO.getId())) {
            log.warn("onNotiyReqJobResult: 陈旧作业结果，丢弃 reqJobId={}, reqRowId={}", reqDO.getReqJobId(), reqDO.getId());
            return true;
        }

        if (reqJobSuccess(reqDO.getStatus())) {
            boolean hasPreviousDataJobErrorMessage = StringUtils.hasText(event.getDataJobErrorMessage());
            // 成功：如果上次失败曾写入错误信息，清空它
            if (hasPreviousDataJobErrorMessage) {
                taskEventsRepository.lambdaUpdate()
                        .setSql("data_job_error_message = NULL")
                        .eq(RtTaskEventsDO::getStatus, NORMAL_STATUS)
                        .eq(RtTaskEventsDO::getId, event.getId())
                        .update();
                event.setDataJobErrorMessage(null);
                log.info("onNotiyReqJobResult: 清空上次失败错误信息 eventId={}", event.getId());
            }
            taskEventsRepository.lambdaUpdate()
                    .set(RtTaskEventsDO::getDataStatus, DataStatusEnum.ASSOCIATING.getValue())
                    .setSql("data_address = NULL")
                    .eq(RtTaskEventsDO::getStatus, NORMAL_STATUS)
                    .eq(RtTaskEventsDO::getId, event.getId())
                    .update();
            event.setDataStatus(DataStatusEnum.ASSOCIATING.getValue());
            event.setDataAddress(null);
            boolean dataAddressUpdated = false;
            if (StringUtils.hasText(event.getPingcodeBugId())) {
                log.info("onNotiyReqJobResult: reqJob完成，立即回填PingCode数据地址 eventId={}, pingcodeBugId={}", event.getId(), event.getPingcodeBugId());
                dataAddressUpdated = updatePingCodeDataAddress(event);
            } else {
                log.info("onNotiyReqJobResult: reqJob完成但未绑定PingCode，跳过实时回填 eventId={}", event.getId());
            }
            taskEventsRepository.lambdaUpdate()
                    .set(RtTaskEventsDO::getDataStatus, DataStatusEnum.ASSOCIATION_COMPLETED.getValue())
                    .eq(RtTaskEventsDO::getStatus, NORMAL_STATUS)
                    .eq(RtTaskEventsDO::getId, event.getId())
                    .update();
            log.info("onNotiyReqJobResult: reqJob完成状态已回写 eventId={}, dataAddressUpdated={}", event.getId(), dataAddressUpdated);
            // 成功：如果上次失败曾写入错误标签，清空它
            if (hasPreviousDataJobErrorMessage && StringUtils.hasText(event.getPingcodeBugId())
                    && pingCodeProperties.isExceptionLabelEnabled(event.getProjectId())) {
                try {
                    updatePingCodeExceptionLabel(event.getPingcodeBugId(), event.getProjectId(), null);
                    log.info("onNotiyReqJobResult: 清空上次失败异常标签 eventId={}, pingcodeBugId={}", event.getId(), event.getPingcodeBugId());
                } catch (Exception e) {
                    log.warn("onNotiyReqJobResult: 清空异常标签失败 eventId={}, e={}", event.getId(), e.getMessage());
                }
            }
        } else if (reqJobFail(reqDO.getStatus())) {
            // 失败：将错误原因写入 rt_task_events
            String errorMsg = reqDO.getCauseMsg();
            if (StringUtils.hasText(errorMsg)) {
                taskEventsRepository.lambdaUpdate()
                        .set(RtTaskEventsDO::getDataJobErrorMessage, errorMsg)
                        .eq(RtTaskEventsDO::getStatus, NORMAL_STATUS)
                        .eq(RtTaskEventsDO::getId, event.getId())
                        .update();
                event.setDataJobErrorMessage(errorMsg);
                log.info("onNotiyReqJobResult: reqJob失败，错误信息已写入 eventId={}, errorMsg={}", event.getId(), errorMsg);
                // 根据错误信息关键字匹配并更新 PingCode 切片异常标签
                if (StringUtils.hasText(event.getPingcodeBugId())
                        && pingCodeProperties.isExceptionLabelEnabled(event.getProjectId())) {
                    String matchedOptionId = matchExceptionLabel(errorMsg);
                    if (matchedOptionId != null) {
                        try {
                            updatePingCodeExceptionLabel(event.getPingcodeBugId(), event.getProjectId(), matchedOptionId);
                        } catch (Exception e) {
                            log.warn("onNotiyReqJobResult: 更新切片异常标签失败 eventId={}, e={}", event.getId(), e.getMessage());
                        }
                    } else {
                        log.info("onNotiyReqJobResult: 未匹配到切片异常标签 eventId={}, errorMsg={}", event.getId(), errorMsg);
                    }
                }
            }
        }
        return true;
    }

    private boolean reqJobSuccess(Integer status) {
        return Objects.equals(status, BizConstant.DataJobReq.STATUS_FINISH)
                || Objects.equals(status, BizConstant.DataJobReq.STATUS_PART_SUCCESS);
    }

    private boolean reqJobFail(Integer status) {
        return Objects.equals(status, BizConstant.DataJobReq.STATUS_FAIL);
    }

    private boolean reqJobCancel(Integer status) {
        return Objects.equals(status, BizConstant.DataJobReq.STATUS_CANCEL);
    }

    /**
     * 保存 PingCode Webhook 问题记录。
     * <p>
     * 对已存在记录会检测切片参数（车号/事件时间）变更：PingCode 上的车号、时间可能被修正，
     * 检测到变更后作废旧作业链并按新参数重建。
     */
    public void savePingCodeWebhook(PingCodeWebhookReq pingCodeWebhookReq) {
        Map<String, Object> properties = Optional.ofNullable(pingCodeWebhookReq.getProperties()).orElse(Collections.emptyMap());
        String title = pingCodeWebhookReq.getTitle();
        String pingCodeBugId = pingCodeWebhookReq.getId();
        String identifier = pingCodeWebhookReq.getIdentifier();
        String projectId = resolveProjectId(pingCodeWebhookReq);

        log.info("savePingCodeWebhook: projectId={}, id={}, identifier={}, title={}", projectId, pingCodeBugId, identifier, title);

        RtTaskEventsDO existing = findByPingCodeIssueCompat(pingCodeBugId, identifier).orElse(null);
        if (existing == null) {
            RtTaskEventsDO event = initPingCodeWebhookEvent();
            fillPingCodeWebhookEvent(event, pingCodeWebhookReq, properties);
            boolean success = taskEventsRepository.saveOrUpdate(event);
            if (!success) {
                throw new IllegalStateException("PingCode webhook 问题记录保存失败");
            }
            createJobForEvent(event);
            return;
        }

        // 已存在记录：检测切片参数变更
        String newVin = resolveVehicleNoFromProperties(projectId, properties);
        Date newEventTime = PingCodeUtils.resolveWebhookTime(null, PingCodeUtils.propertyAsString(properties, PingCodeUtils.ISSUE_TIME_PROPERTY_KEY));
        String newBugLevel = resolveBugLevelFromProperties(projectId, properties);
        if (isSliceParamChanged(existing, newVin, newEventTime)) {
            applyPingCodeChangeEvent(existing, title, newVin, newEventTime, newBugLevel);
            return;
        }

        // bug级别变化时：未下发到agent则重建作业链，已下发仅更新数据库
        if (!Objects.equals(existing.getBugLevel(), newBugLevel)) {
            if (!hasDataJobDispatched(existing)) {
                log.info("savePingCodeWebhook: bug级别变更且未下发到agent，重建作业链 eventId={}, bugLevel {}->{}",
                        existing.getId(), existing.getBugLevel(), newBugLevel);
                applyPingCodeChangeEvent(existing, title, existing.getVin(), existing.getEventTime(), newBugLevel);
                return;
            } else if (StringUtils.hasText(newBugLevel)) {
                taskEventsRepository.lambdaUpdate()
                        .set(RtTaskEventsDO::getBugLevel, newBugLevel)
                        .eq(RtTaskEventsDO::getId, existing.getId())
                        .update();
                existing.setBugLevel(newBugLevel);
                updateReqJobParamBugLevel(existing, newBugLevel);
                log.info("savePingCodeWebhook: bug级别已更新（已下发，不重建） eventId={}, bugLevel={}", existing.getId(), newBugLevel);
            }
        }

        // 作业未同步时重试创建（createJob 幂等）
        if (Objects.equals(existing.getDataJobSyncStatus(), 0)) {
            createJobForEvent(existing);
        }
    }

    /**
     * 判断切片参数（车号/事件时间）是否变化。
     * 新解析的车号或时间为空时视为未变化，避免字段被清空误作废有效作业链；
     * 时间按秒粒度比较，避免毫秒差异导致误判。
     */
    private boolean isSliceParamChanged(RtTaskEventsDO existing, String newVin, Date newEventTime) {
        if (!StringUtils.hasText(newVin) || newEventTime == null) {
            return false;
        }
        if (!Objects.equals(existing.getVin(), newVin)) {
            return true;
        }
        return existing.getEventTime() == null || existing.getEventTime().getTime() / 1000 != newEventTime.getTime() / 1000;
    }

    /**
     * 处理 PingCode 切片参数变更：作废旧作业链 → 重置事件 → 按新参数重建作业。
     * 事件级分布式锁保护，防止定时任务/Webhook 并发重建。
     */
    private void applyPingCodeChangeEvent(RtTaskEventsDO event, String newTitle, String newVin, Date newEventTime, String newBugLevel) {
        RLock lock = redissonClient.getLock(EVENT_CHANGE_LOCK_PREFIX + event.getId());
        boolean locked;
        try {
            locked = lock.tryLock(3, 30, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            log.warn("applyPingCodeChangeEvent: 获取锁被中断 eventId={}", event.getId());
            return;
        }
        if (!locked) {
            log.warn("applyPingCodeChangeEvent: 获取锁失败，本轮跳过 eventId={}", event.getId());
            return;
        }
        try {
            // 重新读取最新记录，防止其他节点已处理
            RtTaskEventsDO latest = taskEventsRepository.getById(event.getId());
            if (latest == null || (!isSliceParamChanged(latest, newVin, newEventTime) && Objects.equals(latest.getBugLevel(), newBugLevel))) {
                log.info("applyPingCodeChangeEvent: 无变更或已被处理 eventId={}", event.getId());
                return;
            }
            log.info("applyPingCodeChangeEvent: 检测到切片参数变更 eventId={}, vin {}->{}, eventTime {}->{}",
                    latest.getId(), latest.getVin(), newVin, latest.getEventTime(), newEventTime);

            String causeCode = StatusCause.PINGCODE_PARAM_CHANGED.getCode();
            String causeMsg = StatusCause.PINGCODE_PARAM_CHANGED.getDesc() + "（eventId=" + latest.getId() + "）";

            // 1. 作废旧作业链（活跃 req + 终态 req + 级联 job）
            invalidateEventJobChain(latest.getId(), causeCode, causeMsg);

            // 2. 重置事件状态：覆盖新参数，重置同步/数据状态
            taskEventsRepository.lambdaUpdate()
                    .set(RtTaskEventsDO::getVin, newVin)
                    .set(RtTaskEventsDO::getEventTime, newEventTime)
                    .set(RtTaskEventsDO::getEventTitle, newTitle)
                    .set(RtTaskEventsDO::getBugLevel, newBugLevel)
                    .set(RtTaskEventsDO::getDataJobSyncStatus, 0)
                    .set(RtTaskEventsDO::getDataStatus, PENDING_DATA_STATUS)
                    .setSql("data_address = NULL")
                    .setSql("data_job_error_message = NULL")
                    .eq(RtTaskEventsDO::getId, latest.getId())
                    .update();
            latest = taskEventsRepository.getById(latest.getId());

            // 3. 按新参数重建数据作业
            createJobForEvent(latest);
        } finally {
            if (lock.isHeldByCurrentThread()) {
                lock.unlock();
            }
        }
    }

    /**
     * 作废事件名下全部作业链：
     * 1) 取消活跃 req（INIT/WAIT/PROGRESS）并级联取消其下非终态 job，多轮循环覆盖状态变化；
     * 2) 将终态 req（FINISH/PART_SUCCESS/FAIL）置为 CANCEL，防止同 reqJobId 被 lockByReqJobIdForUpdate 命中。
     */
    private void invalidateEventJobChain(Long eventId, String causeCode, String causeMsg) {
        String reqJobIdPrefix = DataJobCreateRequestFactory.roadTestTaskEventReqId(eventId, "");
        int cancelledReqCount = 0;
        for (int round = 0; round < 3; round++) {
            List<DataJobReqDO> activeReqs = dataJobReqRepository.lambdaQuery()
                    .likeRight(DataJobReqDO::getReqJobId, reqJobIdPrefix)
                    .in(DataJobReqDO::getStatus,
                            BizConstant.DataJobReq.STATUS_INIT,
                            BizConstant.DataJobReq.STATUS_WAIT,
                            BizConstant.DataJobReq.STATUS_PROGRESS)
                    .list();
            if (activeReqs.isEmpty()) {
                break;
            }
            for (DataJobReqDO reqDO : activeReqs) {
                try {
                    dataJobReqRepository.modifyReqJobUpdateCancel(reqDO, causeCode, causeMsg);
                } catch (Exception e) {
                    log.warn("invalidateEventJobChain: 取消reqJob失败 reqJobId={}, e={}", reqDO.getReqJobId(), e.getMessage());
                }
            }
            List<Long> reqRowIds = activeReqs.stream().map(DataJobReqDO::getId).collect(Collectors.toList());
            int cancelledJobs = dataJobRepository.cancelActiveJobsByReqRowIds(reqRowIds, causeCode, causeMsg);
            cancelledReqCount += activeReqs.size();
            log.info("invalidateEventJobChain: eventId={}, round={}, cancelledReqs={}, cancelledJobs={}",
                    eventId, round, activeReqs.size(), cancelledJobs);
        }
        if (cancelledReqCount == 0) {
            log.info("invalidateEventJobChain: 无活跃作业请求 eventId={}", eventId);
        }
        // 取消终态 req，使 lockByReqJobIdForUpdate（排除 CANCEL）不再命中旧记录
        int cancelledTerminal = dataJobReqRepository.cancelTerminalReqsByPrefix(reqJobIdPrefix, causeCode, causeMsg);
        if (cancelledTerminal > 0) {
            log.info("invalidateEventJobChain: 取消终态req数量={}, eventId={}", cancelledTerminal, eventId);
        }
    }

    private Optional<RtTaskEventsDO> findByPingCodeIssueCompat(String pingCodeBugId, String issueKey) {
        if (StringUtils.hasText(pingCodeBugId)) {
            Optional<RtTaskEventsDO> event = taskEventsRepository.lambdaQuery()
                    .eq(RtTaskEventsDO::getPingcodeBugId, pingCodeBugId)
                    .eq(RtTaskEventsDO::getStatus, NORMAL_STATUS)
                    .oneOpt();
            if (event.isPresent()) {
                return event;
            }
        }
        if (!StringUtils.hasText(issueKey)) {
            return Optional.empty();
        }
        return taskEventsRepository.lambdaQuery()
                .eq(RtTaskEventsDO::getIssueKey, issueKey)
                .eq(RtTaskEventsDO::getStatus, NORMAL_STATUS)
                .oneOpt();
    }

    private RtTaskEventsDO initPingCodeWebhookEvent() {
        return RtTaskEventsDO.builder()
                .status(NORMAL_STATUS)
                .dataStatus(PENDING_DATA_STATUS)
                .dataJobSyncStatus(0)
                .build();
    }

    private void fillPingCodeWebhookEvent(RtTaskEventsDO event, PingCodeWebhookReq req, Map<String, Object> properties) {
        String projectId = resolveProjectId(req);
        Date eventTime = PingCodeUtils.resolveWebhookTime(null,
                PingCodeUtils.propertyAsString(properties, PingCodeUtils.ISSUE_TIME_PROPERTY_KEY));
        String title = req.getTitle();
        String source = resolveSourceFromProperties(projectId, properties);
        String bugLevel = resolveBugLevelFromProperties(projectId, properties);
        event.setEventTitle(title)
                .setPingcodeBugId(req.getId())
                .setProjectId(projectId)
                .setIssueKey(req.getIdentifier())
                .setVin(resolveVehicleNoFromProperties(projectId, properties))
                .setEventTime(eventTime)
                .setSource(source)
                .setBugLevel(bugLevel);
    }

    /**
     * 从属性中解析 PingCode 工作项来源（tui/trigger）
     * 通过比较 chuangjianlaiyuan 属性值与缓存的 tui/trigger 选项 ID 来确定来源
     */
    private String resolveSourceFromProperties(String projectId, Map<String, Object> properties) {
        if (!StringUtils.hasText(projectId) || properties == null) {
            return null;
        }
        Object sourceValue = properties.get(PingCodeUtils.SOURCE_PROPERTY_KEY);
        if (sourceValue == null) {
            return null;
        }
        String sourceOptionId = String.valueOf(sourceValue);
        String tuiId = pingCodeCacheRepository.getChuangjianlaiyuanTuiId(projectId);
        if (sourceOptionId.equals(tuiId)) {
            return ReqJobOrigin.Tui.getCode();
        }
        String triggerId = pingCodeCacheRepository.getChuangjianlaiyuanTriggerId(projectId);
        if (sourceOptionId.equals(triggerId)) {
            return ReqJobOrigin.Trigger.getCode();
        }
        return null;
    }

    private String resolveProjectId(PingCodeWebhookReq req) {
        return Optional.ofNullable(req.getProject())
                .map(PingCodeWebhookReq.Project::getId)
                .orElse(null);
    }

    /**
     * 从项目配置的车辆字段获取车号
     * 该字段为 option _id 数组，通过 Redis 缓存解析为实际车号
     */
    private String resolveVehicleNoFromProperties(String projectId, Map<String, Object> properties) {
        PingCodeProperties.ProjectConfig config = pingCodeProperties.findProject(projectId);
        String vehiclePropertyKey = config != null ? config.getVehiclePropertyKey() : null;
        List<String> optionIds = PingCodeUtils.extractVehicleOptionIds(properties, vehiclePropertyKey);
        if (optionIds.isEmpty()) {
            return null;
        }
        return optionIds.stream()
                .map(optionId -> pingCodeCacheRepository.getVehicleNoByOptionId(projectId, optionId))
                .filter(StringUtils::hasText)
                .map(VehicleNoUtils::normalize)
                .collect(Collectors.joining(","));
    }

    /**
     * 从项目配置的 bug级别属性字段获取 bug级别
     * 该字段为单选 option _id，通过 Redis 缓存解析为实际级别文本（如 A/B/C）
     */
    private String resolveBugLevelFromProperties(String projectId, Map<String, Object> properties) {
        if (!StringUtils.hasText(projectId) || properties == null) {
            return null;
        }
        PingCodeProperties.ProjectConfig config = pingCodeProperties.findProject(projectId);
        String bugLevelPropertyKey = config != null ? config.getBugLevelPropertyKey() : null;
        if (!StringUtils.hasText(bugLevelPropertyKey)) {
            return null;
        }
        Object bugLevelValue = properties.get(bugLevelPropertyKey);
        if (bugLevelValue == null) {
            return null;
        }
        String optionId = String.valueOf(bugLevelValue);
        if (!StringUtils.hasText(optionId)) {
            return null;
        }
        String level = pingCodeCacheRepository.getBugLevelByOptionId(projectId, optionId);
        if (!StringUtils.hasText(level)) {
            log.warn("resolveBugLevelFromProperties: 未找到bug级别缓存 projectId={}, optionId={}", projectId, optionId);
        }
        return level;
    }

    /**
     * 判断事件对应的 data_job 是否已生成（agent 是否已接收任务）。
     * 通过查询 data_job 表中是否存在该事件 reqJobId 对应的记录来判断。
     */
    private boolean hasDataJobDispatched(RtTaskEventsDO event) {
        if (event.getId() == null || !StringUtils.hasText(event.getVin())) {
            return false;
        }
        String reqJobId = DataJobCreateRequestFactory.roadTestTaskEventReqId(event.getId(), event.getVin());
        long count = dataJobRepository.lambdaQuery()
                .eq(DataJobDO::getReqJobId, reqJobId)
                .count();
        return count > 0;
    }

    /**
     * 更新活跃 data_job_req 的 param 中的 bugLevel。
     * 不重建作业链，仅修改 param JSON，使后续新 agent 下发时拿到最新级别。
     */
    private void updateReqJobParamBugLevel(RtTaskEventsDO event, String newBugLevel) {
        try {
            String reqJobIdPrefix = DataJobCreateRequestFactory.roadTestTaskEventReqId(event.getId(), "");
            List<DataJobReqDO> activeReqs = dataJobReqRepository.lambdaQuery()
                    .likeRight(DataJobReqDO::getReqJobId, reqJobIdPrefix)
                    .ne(DataJobReqDO::getStatus, BizConstant.DataJobReq.STATUS_CANCEL)
                    .list();
            for (DataJobReqDO reqDO : activeReqs) {
                String param = reqDO.getParam();
                if (!StringUtils.hasText(param)) continue;
                Map<String, Object> paramMap = OBJECT_MAPPER.readValue(param, new TypeReference<Map<String, Object>>() {});
                Object eventsObj = paramMap.get("events");
                if (eventsObj instanceof List<?> events) {
                    for (Object e : events) {
                        if (e instanceof Map) {
                            ((Map<String, Object>) e).put("bugLevel", newBugLevel);
                        }
                    }
                }
                reqDO.setParam(OBJECT_MAPPER.writeValueAsString(paramMap));
                dataJobReqRepository.updateById(reqDO);
            }
            if (!activeReqs.isEmpty()) {
                log.info("updateReqJobParamBugLevel: 已更新 {} 个活跃reqJob的bugLevel eventId={}, bugLevel={}",
                        activeReqs.size(), event.getId(), newBugLevel);
            }
        } catch (Exception e) {
            log.warn("updateReqJobParamBugLevel: 更新reqJob param失败 eventId={}, e={}", event.getId(), e.getMessage());
        }
    }

}
