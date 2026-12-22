package com.deepway.adc.data.collection.service.tagging;

import com.deepway.adc.data.collection.api.tagging.dto.TagStationClockRespDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationDeleteRecordReqDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationLoginReqDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationLoginRespDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationManualRecordReqDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationOpenTaskReqDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationOpenTaskRespDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationPanelRespDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationRecordRespDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationStartReqDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationStartRespDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationStopReqDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationSubmitReqDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationSubmitRespDTO;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagAccessCodeDO;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagPlanDO;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagPlanItemDO;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagRecordDO;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagTaskDO;
import com.deepway.adc.data.collection.dal.redis.tagging.TagIdempotencyRedisDAO;
import com.deepway.adc.data.collection.dal.redis.tagging.TagLoginLockRedisDAO;
import com.deepway.adc.data.collection.dal.redis.tagging.TagRunningRedisDAO;
import com.deepway.adc.data.collection.dal.redis.tagging.TagStationSessionRedisDAO;
import com.deepway.adc.data.collection.enums.tagging.TagAccessCodeStatusEnum;
import com.deepway.adc.data.collection.enums.tagging.TagInputModeEnum;
import com.deepway.adc.data.collection.enums.tagging.TagPlanStatusEnum;
import com.deepway.adc.data.collection.enums.tagging.TagRecordStatusEnum;
import com.deepway.adc.data.collection.enums.tagging.TagTaskStatusEnum;
import com.deepway.adc.data.collection.repository.tagging.TagAccessCodeRepository;
import com.deepway.adc.data.collection.repository.tagging.TagPlanItemRepository;
import com.deepway.adc.data.collection.repository.tagging.TagPlanRepository;
import com.deepway.adc.data.collection.repository.tagging.TagRecordRepository;
import com.deepway.adc.data.collection.repository.tagging.TagTaskRepository;
import com.deepway.adc.data.collection.service.dto.tagging.TagStationSessionDTO;
import com.deepway.adc.framework.common.util.json.JsonUtils;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.validation.annotation.Validated;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_ACCESS_CODE_DISABLED;
import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_ACCESS_CODE_EXPIRED;
import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_ACCESS_CODE_LOGIN_LOCKED;
import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_ACCESS_CODE_NOT_EXISTS;
import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_PLAN_CLOSED;
import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_PLAN_DATE_INVALID;
import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_PLAN_ITEM_NOT_EXISTS;
import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_PLAN_NOT_EXISTS;
import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_RECORD_ACT_NOT_ALLOWED;
import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_RECORD_NOT_EXISTS;
import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_RECORD_NOT_RUNNING;
import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_RECORD_RUNNING_CONFLICT;
import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_RECORD_TIME_INVALID;
import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_STATION_NO_TASK;
import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_STATION_TOKEN_INVALID;
import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_TASK_NOT_EXISTS;
import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_TASK_NOT_RUNNING;
import static com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants.TAG_VEHICLE_NOT_IN_SCOPE;
import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;

/**
 * 外网打标台 Service 实现。
 */
@Service
@Validated
@Slf4j
public class TagStationServiceImpl implements TagStationService {

    /** 业务时刻统一按 Asia/Shanghai 解释，与作业 biz_date、跨零点匹配口径一致。 */
    private static final ZoneId ZONE_SHANGHAI = ZoneId.of("Asia/Shanghai");
    /** 单条记录时长上限 24 小时，与 dc_tag_record CHECK 约束一致。 */
    private static final long MAX_RECORD_DURATION_MS = 86_400_000L;

    @Resource
    private TagAccessCodeRepository tagAccessCodeRepository;
    @Resource
    private TagPlanRepository tagPlanRepository;
    @Resource
    private TagPlanItemRepository tagPlanItemRepository;
    @Resource
    private TagTaskRepository tagTaskRepository;
    @Resource
    private TagRecordRepository tagRecordRepository;
    @Resource
    private TagTaskService tagTaskService;
    @Resource
    private TagStationSessionRedisDAO tagStationSessionRedisDAO;
    @Resource
    private TagRunningRedisDAO tagRunningRedisDAO;
    @Resource
    private TagLoginLockRedisDAO tagLoginLockRedisDAO;
    @Resource
    private TagIdempotencyRedisDAO tagIdempotencyRedisDAO;

    @Override
    public TagStationLoginRespDTO login(TagStationLoginReqDTO reqDTO) {
        String accessCode = reqDTO.getAccessCode().trim().toUpperCase();
        String planNo = reqDTO.getPlanNo().trim();
        log.info("[login] 打标台登录开始，accessCode={}, planNo={}", maskCode(accessCode), planNo);

        // 1. 防爆破：先查锁定，再校验。
        if (tagLoginLockRedisDAO.isLocked(accessCode)) {
            long remain = tagLoginLockRedisDAO.getLockRemainMinutes(accessCode);
            log.warn("[login] 访问码已锁定，accessCode={}, remainMinutes={}", maskCode(accessCode), remain);
            throw exception(TAG_ACCESS_CODE_LOGIN_LOCKED, remain);
        }

        // 2. 校验访问码：存在、未停用、未过期。任一不满足都记一次失败。
        TagAccessCodeDO code = tagAccessCodeRepository.selectByAccessCode(accessCode);
        if (code == null) {
            return loginFail(accessCode, TAG_ACCESS_CODE_NOT_EXISTS);
        }
        if (TagAccessCodeStatusEnum.DISABLED.getCode().equals(code.getCodeStatus())) {
            return loginFail(accessCode, TAG_ACCESS_CODE_DISABLED);
        }
        LocalDateTime now = LocalDateTime.now();
        if (TagAccessCodeStatusEnum.EXPIRED.getCode().equals(code.getCodeStatus())
                || (code.getExpireTime() != null && code.getExpireTime().isBefore(now))) {
            return loginFail(accessCode, TAG_ACCESS_CODE_EXPIRED);
        }

        // 3. 校验计划：存在且进行中。
        TagPlanDO plan = tagPlanRepository.selectByPlanNo(planNo);
        if (plan == null) {
            return loginFail(accessCode, TAG_PLAN_NOT_EXISTS);
        }
        if (TagPlanStatusEnum.CLOSED.getCode().equals(plan.getPlanStatus())) {
            return loginFail(accessCode, TAG_PLAN_CLOSED);
        }

        // 4. 登录成功：清零失败计数，刷新最近使用时间，签发会话。
        tagLoginLockRedisDAO.clear(accessCode);
        TagAccessCodeDO codeUpdate = new TagAccessCodeDO();
        codeUpdate.setId(code.getId());
        codeUpdate.setLastUsedTime(now);
        // 打标台不使用平台登录态，更新人取已校验访问码绑定的打标人。
        codeUpdate.setUpdater(code.getTagger());
        tagAccessCodeRepository.update(codeUpdate);

        String stationToken = UUID.randomUUID().toString().replace("-", "");
        TagStationSessionDTO session = new TagStationSessionDTO();
        session.setStationToken(stationToken);
        session.setPlanId(plan.getId());
        session.setPlanNo(plan.getPlanNo());
        session.setTagger(code.getTagger());
        session.setAccessCodeId(code.getId());
        // taskId / vehicleNo / bizDate 待 open-task 时补齐。
        tagStationSessionRedisDAO.save(session);

        TagStationLoginRespDTO respDTO = new TagStationLoginRespDTO();
        respDTO.setStationToken(stationToken);
        respDTO.setPlanId(plan.getId());
        respDTO.setPlanNo(plan.getPlanNo());
        respDTO.setPlanName(plan.getPlanName());
        respDTO.setTagger(code.getTagger());
        respDTO.setVehicleScope(plan.getVehicleScope());
        respDTO.setDateFrom(plan.getDateFrom());
        respDTO.setDateTo(plan.getDateTo());
        log.info("[login] 登录成功，accessCode={}, tagger={}, planId={}, stationToken={}", maskCode(accessCode), code.getTagger(), plan.getId(), stationToken);
        return respDTO;
    }

    @Override
    public TagStationOpenTaskRespDTO openTask(TagStationOpenTaskReqDTO reqDTO) {
        TagStationSessionDTO session = loadSession(reqDTO.getStationToken());
        TagPlanDO plan = tagPlanRepository.selectById(session.getPlanId());
        if (plan == null) {
            throw exception(TAG_PLAN_NOT_EXISTS);
        }
        if (TagPlanStatusEnum.CLOSED.getCode().equals(plan.getPlanStatus())) {
            throw exception(TAG_PLAN_CLOSED);
        }
        String vehicleNo = reqDTO.getVehicleNo().trim();
        // 车辆必须在计划白名单内。
        if (plan.getVehicleScope() == null || !plan.getVehicleScope().contains(vehicleNo)) {
            log.warn("[openTask] 车辆不在白名单，planId={}, vehicleNo={}", plan.getId(), vehicleNo);
            throw exception(TAG_VEHICLE_NOT_IN_SCOPE);
        }
        // 业务日期取服务端 Asia/Shanghai 当天，并校验落在计划日期范围内。
        LocalDate bizDate = LocalDate.now(ZONE_SHANGHAI);
        if ((plan.getDateFrom() != null && bizDate.isBefore(plan.getDateFrom()))
                || (plan.getDateTo() != null && bizDate.isAfter(plan.getDateTo()))) {
            log.warn("[openTask] 业务日期超出计划范围，planId={}, bizDate={}, range=[{},{}]", plan.getId(), bizDate, plan.getDateFrom(), plan.getDateTo());
            throw exception(TAG_PLAN_DATE_INVALID);
        }

        Long taskId = tagTaskService.openTask(plan.getId(), vehicleNo, session.getTagger(), session.getAccessCodeId(), bizDate);
        // 作业绑定到会话，后续操作凭 token 认作业。
        session.setTaskId(taskId);
        session.setVehicleNo(vehicleNo);
        session.setBizDate(bizDate);
        tagStationSessionRedisDAO.save(session);

        TagTaskDO task = tagTaskRepository.selectById(taskId);
        TagStationOpenTaskRespDTO respDTO = new TagStationOpenTaskRespDTO();
        respDTO.setTaskId(taskId);
        respDTO.setTaskName(task == null ? null : task.getTaskName());
        respDTO.setVehicleNo(vehicleNo);
        respDTO.setBizDate(bizDate);
        respDTO.setTagger(session.getTagger());
        respDTO.setRecordCount(task == null ? 0 : task.getRecordCount());
        respDTO.setExpireTime(plan.getExpireTime());
        respDTO.setRunningItems(loadRunningItems(taskId));
        log.info("[openTask] 打开作业成功，stationToken={}, taskId={}, vehicleNo={}, bizDate={}, runningCount={}", session.getStationToken(), taskId, vehicleNo, bizDate, respDTO.getRunningItems().size());
        return respDTO;
    }

    @Override
    public TagStationPanelRespDTO panel(String stationToken) {
        TagStationSessionDTO session = loadSession(stationToken);
        Long taskId = requireTask(session);
        List<TagPlanItemDO> items = tagPlanItemRepository.selectListByPlanId(session.getPlanId());
        // 按目录编码分组，保持明细原有顺序（sort_order、id 升序）。
        Map<String, TagStationPanelRespDTO.PanelGroup> groupMap = new LinkedHashMap<>();
        for (TagPlanItemDO item : items) {
            String categoryCode = item.getCategoryCode() == null ? "" : item.getCategoryCode();
            TagStationPanelRespDTO.PanelGroup group = groupMap.computeIfAbsent(categoryCode, key -> {
                TagStationPanelRespDTO.PanelGroup newGroup = new TagStationPanelRespDTO.PanelGroup();
                newGroup.setCategoryCode(key);
                newGroup.setCategoryPath(item.getCategoryPath() == null ? List.of() : item.getCategoryPath());
                newGroup.setButtons(new ArrayList<>());
                return newGroup;
            });
            TagStationPanelRespDTO.PanelButton button = new TagStationPanelRespDTO.PanelButton();
            button.setPlanItemId(item.getId());
            button.setTagCode(item.getTagCode());
            button.setTagName(item.getTagName());
            button.setValueType(item.getValueType());
            button.setTagValue(item.getTagValue());
            button.setSortOrder(item.getSortOrder());
            group.getButtons().add(button);
        }
        TagStationPanelRespDTO respDTO = new TagStationPanelRespDTO();
        respDTO.setTaskId(taskId);
        respDTO.setGroups(new ArrayList<>(groupMap.values()));
        log.info("[panel] 拉取面板，stationToken={}, planId={}, itemCount={}, groupCount={}", stationToken, session.getPlanId(), items.size(), groupMap.size());
        return respDTO;
    }

    @Override
    public TagStationClockRespDTO clock(String stationToken) {
        // 仅校验令牌有效性，返回服务端当前毫秒供前端校准偏移。
        loadSession(stationToken);
        TagStationClockRespDTO respDTO = new TagStationClockRespDTO();
        respDTO.setServerTime(System.currentTimeMillis());
        return respDTO;
    }

    @Override
    public TagStationStartRespDTO start(TagStationStartReqDTO reqDTO) {
        TagStationSessionDTO session = loadSession(reqDTO.getStationToken());
        Long taskId = requireTask(session);
        requireRunningTask(taskId);
        TagPlanItemDO item = requirePlanItem(session.getPlanId(), reqDTO.getPlanItemId());

        long startMillis = System.currentTimeMillis();
        // HSETNX 抢占：同按钮并发只有一次成功，其余判为重复开始。
        boolean acquired = tagRunningRedisDAO.startIfAbsent(taskId, item.getId(), startMillis);
        if (!acquired) {
            log.warn("[start] 按钮已在打点中，重复开始被拒，taskId={}, planItemId={}", taskId, item.getId());
            throw exception(TAG_RECORD_RUNNING_CONFLICT);
        }
        log.info("[start] 开始打点，taskId={}, planItemId={}, tagCode={}, tagValue={}, startMillis={}", taskId, item.getId(), item.getTagCode(), item.getTagValue(), startMillis);
        TagStationStartRespDTO respDTO = new TagStationStartRespDTO();
        respDTO.setPlanItemId(item.getId());
        respDTO.setStartMillis(startMillis);
        return respDTO;
    }

    @Override
    public TagStationRecordRespDTO stop(TagStationStopReqDTO reqDTO) {
        TagStationSessionDTO session = loadSession(reqDTO.getStationToken());
        Long taskId = requireTask(session);
        requireRunningTask(taskId);
        TagPlanItemDO item = requirePlanItem(session.getPlanId(), reqDTO.getPlanItemId());

        // 幂等：离线重放带同一 clientRequestId，命中则直接返回，不重复结算。
        if (!tagIdempotencyRedisDAO.tryAcquire(reqDTO.getClientRequestId())) {
            log.info("[stop] 幂等命中重放，忽略，taskId={}, planItemId={}, clientRequestId={}", taskId, item.getId(), reqDTO.getClientRequestId());
            return duplicateResp(item.getId());
        }

        // 原子取出并删除进行中打点；取不到说明没有进行中的打点。
        Long startMillis = tagRunningRedisDAO.stop(taskId, item.getId());
        if (startMillis == null) {
            log.warn("[stop] 无进行中打点，taskId={}, planItemId={}", taskId, item.getId());
            throw exception(TAG_RECORD_NOT_RUNNING);
        }
        long endMillis = System.currentTimeMillis();
        // 服务端盖章，结束不晚于开始；超 24 小时（忘关）按上限截断，避免触发 CHECK 约束。
        if (endMillis <= startMillis) {
            endMillis = startMillis + 1;
        }
        if (endMillis - startMillis > MAX_RECORD_DURATION_MS) {
            log.warn("[stop] 打点时长超上限，按 24 小时截断，taskId={}, planItemId={}, startMillis={}, rawEndMillis={}", taskId, item.getId(), startMillis, endMillis);
            endMillis = startMillis + MAX_RECORD_DURATION_MS;
        }

        Map<String, Object> clientExt = new LinkedHashMap<>();
        clientExt.put("clientRequestId", reqDTO.getClientRequestId());
        clientExt.put("clientEndMillis", reqDTO.getClientEndMillis());
        clientExt.put("clockOffsetMillis", reqDTO.getClockOffsetMillis());
        TagRecordDO record = buildRecord(session, item, startMillis, endMillis, TagInputModeEnum.REALTIME.getCode(), JsonUtils.toJsonString(clientExt));
        log.info("[stop] 停止打点并结算记录，taskId={}, planItemId={}, recordId={}, start={}, end={}, durationMs={}", taskId, item.getId(), record.getId(), startMillis, endMillis, record.getDurationMs());
        return toRecordResp(record, false);
    }

    @Override
    public TagStationRecordRespDTO addManualRecord(TagStationManualRecordReqDTO reqDTO) {
        TagStationSessionDTO session = loadSession(reqDTO.getStationToken());
        Long taskId = requireTask(session);
        requireRunningTask(taskId);
        TagPlanItemDO item = requirePlanItem(session.getPlanId(), reqDTO.getPlanItemId());

        long startMillis = reqDTO.getStartTime();
        long endMillis = reqDTO.getEndTime();
        // 补录显式起止：必须 end > start 且不超过 24 小时。
        if (endMillis <= startMillis || endMillis - startMillis > MAX_RECORD_DURATION_MS) {
            log.warn("[addManualRecord] 补录时间非法，taskId={}, planItemId={}, start={}, end={}", taskId, item.getId(), startMillis, endMillis);
            throw exception(TAG_RECORD_TIME_INVALID);
        }
        if (!tagIdempotencyRedisDAO.tryAcquire(reqDTO.getClientRequestId())) {
            log.info("[addManualRecord] 幂等命中重放，忽略，taskId={}, planItemId={}, clientRequestId={}", taskId, item.getId(), reqDTO.getClientRequestId());
            return duplicateResp(item.getId());
        }
        // 串行化保护下的去重：同作业完全相同的有效记录已存在则跳过。
        if (tagRecordRepository.existsIdenticalActive(taskId, item.getTagCode(), item.getTagValue(), startMillis, endMillis)) {
            log.info("[addManualRecord] 相同补录记录已存在，跳过，taskId={}, tagCode={}, tagValue={}, start={}, end={}", taskId, item.getTagCode(), item.getTagValue(), startMillis, endMillis);
            return duplicateResp(item.getId());
        }

        Map<String, Object> clientExt = new LinkedHashMap<>();
        clientExt.put("clientRequestId", reqDTO.getClientRequestId());
        clientExt.put("manual", true);
        TagRecordDO record = buildRecord(session, item, startMillis, endMillis, TagInputModeEnum.MANUAL.getCode(), JsonUtils.toJsonString(clientExt));
        log.info("[addManualRecord] 手工补录成功，taskId={}, planItemId={}, recordId={}, start={}, end={}, durationMs={}", taskId, item.getId(), record.getId(), startMillis, endMillis, record.getDurationMs());
        return toRecordResp(record, false);
    }

    @Override
    public List<TagStationRecordRespDTO> recordList(String stationToken) {
        TagStationSessionDTO session = loadSession(stationToken);
        Long taskId = requireTask(session);
        List<TagRecordDO> records = tagRecordRepository.selectListByTaskId(taskId);
        List<TagStationRecordRespDTO> list = new ArrayList<>(records.size());
        for (TagRecordDO record : records) {
            list.add(toRecordResp(record, false));
        }
        log.info("[recordList] 拉取记录列表，stationToken={}, taskId={}, count={}", stationToken, taskId, list.size());
        return list;
    }

    @Override
    public Boolean deleteRecord(TagStationDeleteRecordReqDTO reqDTO) {
        TagStationSessionDTO session = loadSession(reqDTO.getStationToken());
        Long taskId = requireTask(session);
        requireRunningTask(taskId);

        // 幂等：离线重放带同一 clientRequestId，命中则直接返回成功，不重复删除与回退计数。
        if (!tagIdempotencyRedisDAO.tryAcquire(reqDTO.getClientRequestId())) {
            log.info("[deleteRecord] 幂等命中重放，忽略，taskId={}, recordId={}, clientRequestId={}", taskId, reqDTO.getRecordId(), reqDTO.getClientRequestId());
            return true;
        }

        TagRecordDO record = tagRecordRepository.selectById(reqDTO.getRecordId());
        // 记录不属于本作业与不存在同等处理，避免外网凭 recordId 探测他人作业的数据。
        if (record == null || !taskId.equals(record.getTaskId())) {
            log.warn("[deleteRecord] 记录不存在或不属于本作业，taskId={}, recordId={}, recordTaskId={}", taskId, reqDTO.getRecordId(), record == null ? null : record.getTaskId());
            throw exception(TAG_RECORD_NOT_EXISTS);
        }
        // 已筛选的记录可能已参与 CLIP 匹配，打标台不能删，交运营在管理端作废。
        if (TagRecordStatusEnum.CONFIRMED.getCode().equals(record.getRecordStatus())) {
            log.warn("[deleteRecord] 记录已筛选，禁止删除，taskId={}, recordId={}, tagCode={}", taskId, record.getId(), record.getTagCode());
            throw exception(TAG_RECORD_ACT_NOT_ALLOWED);
        }

        tagRecordRepository.deleteById(record.getId(), session.getTagger());
        // 计数回退，自定义 SQL 内 GREATEST(0, ...) 保证不会为负；作业时间边界只扩张不回收，删记录不动边界。
        tagTaskRepository.updateRecordCount(taskId, -1, session.getTagger());
        log.info("[deleteRecord] 删除记录成功，taskId={}, recordId={}, tagCode={}, tagValue={}, start={}, end={}, tagger={}", taskId, record.getId(), record.getTagCode(), record.getTagValue(), record.getStartTime(), record.getEndTime(), session.getTagger());
        return true;
    }

    @Override
    public TagStationSubmitRespDTO submit(TagStationSubmitReqDTO reqDTO) {
        TagStationSessionDTO session = loadSession(reqDTO.getStationToken());
        Long taskId = requireTask(session);
        TagTaskDO task = requireRunningTask(taskId);

        // 实时打点忘关：直接废弃、不落记录。忘关的打点往往时长过长，会匹配到大量无用 CLIP，
        // 与其结算成脏数据，不如丢弃并回传明细ID让前端提醒用户哪些按钮忘了关。
        Map<Object, Object> running = tagRunningRedisDAO.entries(taskId);
        List<Long> discardedPlanItemIds = new ArrayList<>();
        for (Map.Entry<Object, Object> entry : running.entrySet()) {
            Long planItemId = Long.parseLong(entry.getKey().toString());
            long startMillis = Long.parseLong(entry.getValue().toString());
            log.warn("[submit] 进行中打点未结束，废弃不落记录，taskId={}, planItemId={}, startMillis={}, 已运行Ms={}", taskId, planItemId, startMillis, System.currentTimeMillis() - startMillis);
            discardedPlanItemIds.add(planItemId);
        }
        tagRunningRedisDAO.clear(taskId);

        // 置作业为已提交。
        TagTaskDO update = new TagTaskDO();
        update.setId(taskId);
        update.setTaskStatus(TagTaskStatusEnum.SUBMITTED.getCode());
        update.setSubmitTime(LocalDateTime.now());
        update.setRemark(reqDTO.getRemark());
        update.setUpdater(session.getTagger());
        tagTaskRepository.update(update);

        long recordCount = tagRecordRepository.countByTaskIdAndStatuses(taskId, List.of(TagRecordStatusEnum.PENDING.getCode(), TagRecordStatusEnum.CONFIRMED.getCode()));
        TagStationSubmitRespDTO respDTO = new TagStationSubmitRespDTO();
        respDTO.setTaskId(taskId);
        respDTO.setDiscardedCount(discardedPlanItemIds.size());
        respDTO.setDiscardedPlanItemIds(discardedPlanItemIds);
        respDTO.setRecordCount((int) recordCount);
        respDTO.setTaskStatus(TagTaskStatusEnum.SUBMITTED.getCode());
        log.info("[submit] 作业提交完成，stationToken={}, taskId={}, discardedCount={}, recordCount={}", session.getStationToken(), taskId, discardedPlanItemIds.size(), recordCount);
        return respDTO;
    }

    @Override
    public void logout(String stationToken) {
        TagStationSessionDTO session = tagStationSessionRedisDAO.get(stationToken);
        if (session != null && session.getTaskId() != null) {
            // 登出清空进行中打点态，避免残留影响下次开作业。
            tagRunningRedisDAO.clear(session.getTaskId());
        }
        tagStationSessionRedisDAO.delete(stationToken);
        log.info("[logout] 打标台登出，stationToken={}", stationToken);
    }

    // ==================== 内部辅助 ====================

    /** 登录失败统一处理：记一次失败计数后抛对应错误码。 */
    private TagStationLoginRespDTO loginFail(String accessCode, com.deepway.adc.framework.common.exception.ErrorCode errorCode) {
        long fails = tagLoginLockRedisDAO.recordFailure(accessCode);
        log.warn("[login] 登录失败，accessCode={}, failCount={}, errorCode={}", maskCode(accessCode), fails, errorCode.getCode());
        throw exception(errorCode);
    }

    /** 读取会话，令牌失效抛错。 */
    private TagStationSessionDTO loadSession(String stationToken) {
        if (stationToken == null || stationToken.isBlank()) {
            throw exception(TAG_STATION_TOKEN_INVALID);
        }
        TagStationSessionDTO session = tagStationSessionRedisDAO.get(stationToken);
        if (session == null) {
            log.warn("[loadSession] 会话已失效，stationToken={}", stationToken);
            throw exception(TAG_STATION_TOKEN_INVALID);
        }
        return session;
    }

    /** 会话必须已打开作业。 */
    private Long requireTask(TagStationSessionDTO session) {
        if (session.getTaskId() == null) {
            throw exception(TAG_STATION_NO_TASK);
        }
        return session.getTaskId();
    }

    /** 作业必须存在且进行中，返回作业 DO。 */
    private TagTaskDO requireRunningTask(Long taskId) {
        TagTaskDO task = tagTaskRepository.selectById(taskId);
        if (task == null) {
            throw exception(TAG_TASK_NOT_EXISTS);
        }
        if (!TagTaskStatusEnum.RUNNING.getCode().equals(task.getTaskStatus())) {
            log.warn("[requireRunningTask] 作业非进行中，taskId={}, status={}", taskId, task.getTaskStatus());
            throw exception(TAG_TASK_NOT_RUNNING);
        }
        return task;
    }

    /** 校验明细按钮属于当前计划，返回明细 DO。 */
    private TagPlanItemDO requirePlanItem(Long planId, Long planItemId) {
        TagPlanItemDO item = tagPlanItemRepository.selectById(planItemId);
        if (item == null || !planId.equals(item.getPlanId())) {
            log.warn("[requirePlanItem] 明细不存在或不属于本计划，planId={}, planItemId={}", planId, planItemId);
            throw exception(TAG_PLAN_ITEM_NOT_EXISTS);
        }
        return item;
    }

    /** 读取作业进行中打点，供断线重连恢复按钮状态。 */
    private List<TagStationOpenTaskRespDTO.RunningItem> loadRunningItems(Long taskId) {
        Map<Object, Object> entries = tagRunningRedisDAO.entries(taskId);
        List<TagStationOpenTaskRespDTO.RunningItem> list = new ArrayList<>(entries.size());
        for (Map.Entry<Object, Object> entry : entries.entrySet()) {
            TagStationOpenTaskRespDTO.RunningItem runningItem = new TagStationOpenTaskRespDTO.RunningItem();
            runningItem.setPlanItemId(Long.parseLong(entry.getKey().toString()));
            runningItem.setStartMillis(Long.parseLong(entry.getValue().toString()));
            list.add(runningItem);
        }
        return list;
    }

    /**
     * 组装并落库一条打标记录，同时回填作业计数与时间边界。
     * 记录初始状态为待筛选，需运营确认后才参与 CLIP 匹配。
     */
    private TagRecordDO buildRecord(TagStationSessionDTO session, TagPlanItemDO item, long startMillis, long endMillis, Integer inputMode, String clientExt) {
        TagRecordDO record = new TagRecordDO();
        record.setTaskId(session.getTaskId());
        record.setPlanId(session.getPlanId());
        record.setPlanItemId(item.getId());
        record.setTagCode(item.getTagCode());
        record.setTagName(item.getTagName());
        record.setTagValue(item.getTagValue());
        record.setValueType(item.getValueType());
        record.setVehicleNo(session.getVehicleNo());
        record.setStartTime(startMillis);
        record.setEndTime(endMillis);
        record.setDurationMs(endMillis - startMillis);
        // 业务日期仅供管理筛选：开始取 start 的自然日，结束取 end-1 的自然日（跨天时不同）。
        record.setBizDate(toBizDate(startMillis));
        record.setEndBizDate(toBizDate(endMillis - 1));
        record.setRecordStatus(TagRecordStatusEnum.PENDING.getCode());
        record.setInputMode(inputMode);
        record.setTagger(session.getTagger());
        record.setClientExt(clientExt == null ? "" : clientExt);
        // 外网无平台登录用户，审计列写打标人。
        record.setCreator(session.getTagger());
        record.setUpdater(session.getTagger());
        tagRecordRepository.insert(record);
        // 自定义 SQL 不走实体审计填充，回填作业时显式传入打标人。
        tagTaskRepository.updateRecordCount(session.getTaskId(), 1, session.getTagger());
        tagTaskRepository.expandRecordTimeBounds(session.getTaskId(), startMillis, endMillis, session.getTagger());
        return record;
    }

    private LocalDate toBizDate(long epochMillis) {
        return Instant.ofEpochMilli(epochMillis).atZone(ZONE_SHANGHAI).toLocalDate();
    }

    private TagStationRecordRespDTO toRecordResp(TagRecordDO record, boolean duplicate) {
        TagStationRecordRespDTO respDTO = new TagStationRecordRespDTO();
        respDTO.setRecordId(record.getId());
        respDTO.setPlanItemId(record.getPlanItemId());
        respDTO.setTagCode(record.getTagCode());
        respDTO.setTagName(record.getTagName());
        respDTO.setTagValue(record.getTagValue());
        respDTO.setStartTime(record.getStartTime());
        respDTO.setEndTime(record.getEndTime());
        respDTO.setDurationMs(record.getDurationMs());
        respDTO.setRecordStatus(record.getRecordStatus());
        respDTO.setInputMode(record.getInputMode());
        respDTO.setDuplicate(duplicate);
        return respDTO;
    }

    /** 幂等命中时返回的空记录响应。 */
    private TagStationRecordRespDTO duplicateResp(Long planItemId) {
        TagStationRecordRespDTO respDTO = new TagStationRecordRespDTO();
        respDTO.setPlanItemId(planItemId);
        respDTO.setDuplicate(true);
        return respDTO;
    }

    /** 访问码脱敏，日志只留前两位。 */
    private String maskCode(String accessCode) {
        if (accessCode == null || accessCode.length() <= 2) {
            return "**";
        }
        return accessCode.substring(0, 2) + "****";
    }
}
