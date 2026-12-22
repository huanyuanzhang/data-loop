package com.deepway.adc.datamini.service.impl;

import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.controller.vo.clip.TimeRangeReqVO;
import com.deepway.adc.datamini.controller.vo.mining.MiningTaskClipPageRespVO;
import com.deepway.adc.datamini.controller.vo.mining.MiningTaskConditionSnapshotReqVO;
import com.deepway.adc.datamini.controller.vo.mining.MiningTaskCreateReqVO;
import com.deepway.adc.datamini.controller.vo.mining.MiningTaskDetailRespVO;
import com.deepway.adc.datamini.controller.vo.mining.MiningTaskLatestRoundRespVO;
import com.deepway.adc.datamini.controller.vo.mining.MiningTaskListRespVO;
import com.deepway.adc.datamini.controller.vo.mining.MiningTaskRespVO;
import com.deepway.adc.datamini.controller.vo.mining.MiningTaskRoundInfoRespVO;
import com.deepway.adc.datamini.controller.vo.mining.MiningTaskRoundRespVO;
import com.deepway.adc.datamini.enums.MiningTaskStatusEnum;
import com.deepway.adc.datamini.dal.dataobject.MiningTaskDO;
import com.deepway.adc.datamini.dal.dataobject.MiningTaskRoundDO;
import com.deepway.adc.datamini.repository.MiningTaskRepository;
import com.deepway.adc.datamini.repository.MiningTaskResultRepository;
import com.deepway.adc.datamini.repository.MiningTaskRoundRepository;
import com.deepway.adc.datamini.config.MiningTaskProperties;
import com.deepway.adc.datamini.service.MiningTaskService;
import com.deepway.adc.datamini.service.adapter.tagging.ConditionRange;
import com.deepway.adc.datamini.service.adapter.tagging.DtRangeResolver;
import com.deepway.adc.datamini.service.adapter.tagging.TagFilterFolder;
import com.deepway.adc.datamini.service.adapter.tagging.TagFormRouter;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mzt.logapi.starter.annotation.LogRecord;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.validation.annotation.Validated;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ThreadLocalRandom;
import java.util.stream.Collectors;

import static com.deepway.adc.datamini.enums.ErrorCodeConstants.*;
import static com.deepway.adc.datamini.enums.LogRecordConstants.*;
import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;
import static com.deepway.adc.framework.security.core.util.SecurityFrameworkUtils.*;

/**
 * 挖掘任务服务实现（创建 / 详情 / 列表 / 重跑 / 最新轮次 / 结果分页）
 */
@Slf4j
@Service
@Validated
public class MiningTaskServiceImpl implements MiningTaskService {

    /** 详情接口轮次历史返回条数（6.4：默认最近 N 轮，建议 20） */
    private static final int RECENT_ROUNDS_LIMIT = 20;

    /** task_no 生成：MT + yyyyMMddHHmmss + 3 位随机数（C2；uk_mining_task_no 唯一索引兜底） */
    private static final DateTimeFormatter TASK_NO_FMT = DateTimeFormatter.ofPattern("yyyyMMddHHmmss");

    /** task_no 冲突重试次数（唯一索引兜底下的极小概率碰撞） */
    private static final int TASK_NO_RETRY = 3;

    /** 相对时间天数上限（1~365，防误传超大值导致全量扫描） */
    private static final int MAX_RELATIVE_DAYS = 365;

    @Resource
    private MiningTaskRepository miningTaskRepository;
    @Resource
    private MiningTaskRoundRepository miningTaskRoundRepository;
    @Resource
    private MiningTaskResultRepository miningTaskResultRepository;
    @Resource
    private MiningTaskProperties miningTaskProperties;
    @Resource
    private DtRangeResolver dtRangeResolver;
    @Resource
    private TagFilterFolder tagFilterFolder;
    @Resource
    private TagFormRouter tagFormRouter;
    @Resource
    private ObjectMapper objectMapper;

    @Override
    @LogRecord(type = MINING_TASK_TYPE, subType = MINING_TASK_CREATE_SUB_TYPE, bizNo = "{{#_ret.id}}", success = MINING_TASK_CREATE_SUCCESS)
    @Transactional(rollbackFor = Exception.class)
    public MiningTaskDetailRespVO createTask(MiningTaskCreateReqVO request) {
        MiningTaskConditionSnapshotReqVO condition = request.getCondition();
        // C4 确定性预检 1：采集时间两种形态（固定范围 start/end、相对时间 days）互斥且能派生 dt 分区（R1）
        TimeRangeReqVO collectTime = condition.getCollectTime();
        boolean relativeMode = collectTime != null && collectTime.getDays() != null;
        boolean fixedMode = collectTime != null && (StringUtils.hasText(collectTime.getStart())
                || StringUtils.hasText(collectTime.getEnd()));
        if (relativeMode && fixedMode) {
            throw exception(INVALID_COLLECT_TIME, "固定范围（start/end）与相对时间（days）互斥，只能选择一种");
        }
        if (relativeMode && (collectTime.getDays() < 1 || collectTime.getDays() > MAX_RELATIVE_DAYS)) {
            throw exception(INVALID_COLLECT_TIME, "相对天数 days 需在 1~" + MAX_RELATIVE_DAYS + " 之间，当前 " + collectTime.getDays());
        }
        if (collectTime == null || (!fixedMode && !relativeMode)
                || dtRangeResolver.resolve(collectTime) == null) {
            throw exception(MISSING_COLLECT_TIME);
        }
        // C4 确定性预检 2：joiner 协议 + 跨行域 OR 行域校验（20007，设计文档 §4.2/§4.3）→ 创建时当场拒绝，
        //   不让存量非法快照进待调度队列；Phase 2 开关放开后由块级布尔编译器以 UNION 表达
        String protocolReject = tagFilterFolder.validateProtocol(condition.getTagFilter());
        if (protocolReject != null) {
            throw exception(FORM_REJECTED, "20007", protocolReject);
        }
        List<ConditionGroupReqVO> normalized = tagFormRouter.normalizeFrameGrouping(condition.getTagFilter());
        List<ConditionGroupReqVO> foldedTagFilter = tagFilterFolder.fold(normalized);
        String crossDomainReject = tagFormRouter.validateCrossDomainOr(foldedTagFilter);
        if (crossDomainReject != null) {
            // 拒绝串「20007:文案」→ FORM_REJECTED(code, reason)
            int sep = crossDomainReject.indexOf(':');
            throw exception(FORM_REJECTED,
                    crossDomainReject.substring(0, sep), crossDomainReject.substring(sep + 1));
        }
        // C4 确定性预检 3：形态路由拒绝（20004 顶层否定 / 20005 frame 驱动）在折叠后的树上判定（§5.7）
        //   → 创建时当场拒绝，不进待调度队列
        TagFormRouter.TagQueryForm form = tagFormRouter.route(foldedTagFilter);
        if (form.rejectCode() != null) {
            throw exception(FORM_REJECTED, form.rejectCode(), form.rejectReason());
        }
        // C4 确定性预检 3：标签条件区间值合法性（A+B 方案）→ 创建时当场拒绝，避免存量非法快照在调度时才暴露
        String invalidRange = ConditionRange.validateFilter(condition.getTagFilter());
        if (invalidRange != null) {
            throw exception(CONDITION_VALUE_INVALID, invalidRange);
        }

        //获取登陆用户信息
        Long loginUserId = getLoginUserId();
        String loginUserNickname = getLoginUserNickname();

        //组装dao实体
        MiningTaskDO task = new MiningTaskDO();
        task.setTaskNo(generateTaskNo());
        task.setTaskName(request.getName());
        task.setRemark(request.getRemark());
        task.setConditionSnapshot(writeSnapshot(condition));
        // H18：相对时间任务（collectTime.days 非空）置每日自动续跑标记，续跑扫描直接按此列筛
        task.setDailyRerun(relativeMode);
        task.setStatus(MiningTaskStatusEnum.PENDING.getValue());
        task.setCreatorUserId(loginUserId != null? String.valueOf(loginUserId) : miningTaskProperties.getCreator());
        task.setCreator(loginUserNickname != null? loginUserNickname : miningTaskProperties.getCreator());
        task.setTotalHitCount(0L);
        task.setTotalRounds(1); // H6：创建 = 第 1 轮
        task.setLatestIncrementCount(0L);
        task.setDispatchFailCount(0);
        task.setLastError(null);
        miningTaskRepository.insert(task); // 返回自增 id（useGeneratedKeys）

        return toDetailVO(task, List.of());
    }

    @Override
    public MiningTaskDetailRespVO getTaskDetail(Long id) {
        MiningTaskDO task = requireTask(id);
        List<MiningTaskRoundDO> rounds = miningTaskRoundRepository.selectRecentByTaskId(id, RECENT_ROUNDS_LIMIT);
        return toDetailVO(task, rounds);
    }

    @Override
    public MiningTaskListRespVO pageTasks(String status, String keyword, String creator, int pageNum, int pageSize) {
        if (pageNum < 1) {
            pageNum = 1;
        }
        if (pageSize < 1) {
            pageSize = 20;
        }
        if (pageSize > 1000) {
            pageSize = 1000;
        }
        // 状态多值校验（6.5）：逗号分隔取值校验枚举，非法值过滤（保留合法值）
        List<String> validStatuses = status == null || status.isBlank() ? List.of() : Arrays.stream(status.split(",")).map(String::trim).filter(MiningTaskStatusEnum::isValid).distinct().toList();
        String kw = keyword == null || keyword.isBlank() ? null : keyword.trim();
        String cr = creator == null || creator.isBlank() ? null : creator.trim();

        int limit = pageSize;
        int offset = (pageNum - 1) * pageSize;
        List<MiningTaskDO> rows = miningTaskRepository.selectPage(validStatuses, kw, cr, limit, offset);
        long total = miningTaskRepository.selectPageCount(validStatuses, kw, cr);

        // 列表项内嵌全部轮次信息（轮次/时间/总量/增量），一次批量查询避免 N+1
        Map<Long, List<MiningTaskRoundDO>> roundsByTask = rows.isEmpty() ? Map.of()
                : miningTaskRoundRepository.selectByTaskIds(rows.stream().map(MiningTaskDO::getId).toList())
                        .stream()
                        .collect(Collectors.groupingBy(MiningTaskRoundDO::getTaskId));

        MiningTaskListRespVO response = new MiningTaskListRespVO();
        response.setList(rows.stream()
                .map(t -> toVO(t, roundsByTask.getOrDefault(t.getId(), List.of()))).toList());
        response.setPageNum(pageNum);
        response.setPageSize(pageSize);
        response.setTotal(total);
        response.setTotalPages((total + pageSize - 1) / pageSize);
        return response;
    }

    @Override
    @LogRecord(type = MINING_TASK_TYPE, subType = MINING_TASK_RERUN_SUB_TYPE, bizNo = "{{#id}}", success = MINING_TASK_RERUN_SUCCESS)
    public MiningTaskRespVO rerun(Long id) {
        // 只为 30002 存在性校验：重跑会改行，返回值不能用，收尾仍要重查
        requireTask(id);
        // CAS 抢占：仅 SUCCESS/FAILED 可重跑；排队中/执行中拒绝（4.4 / C9）
        int affected = miningTaskRepository.rerun(id);
        if (affected == 0) {
            throw exception(RERUN_NOT_ALLOWED);
        }
        // 重跑后轮次 +1、清零失败计数与错误（H11），返回最新状态待调度器派发
        return toVO(miningTaskRepository.selectById(id));
    }

    @Override
    public MiningTaskLatestRoundRespVO getLatestRound(Long id, Integer roundNo) {
        MiningTaskDO task = requireTask(id);
        MiningTaskLatestRoundRespVO vo = new MiningTaskLatestRoundRespVO();
        vo.setTaskNo(task.getTaskNo());
        vo.setTaskName(task.getTaskName());
        vo.setStatus(task.getStatus());
        vo.setTotalHitCount(task.getTotalHitCount());
        vo.setTotalRounds(task.getTotalRounds());
        // 确定要查询的轮次号：不传默认最新轮次（total_rounds），传则校验范围
        int targetRound;
        if (roundNo == null) {
            targetRound = task.getTotalRounds() == null ? 0 : task.getTotalRounds();
        } else {
            if (roundNo < 1 || task.getTotalRounds() == null || roundNo > task.getTotalRounds()) {
                throw exception(ROUND_INVALID, task.getTotalRounds() == null ? 0 : task.getTotalRounds());
            }
            targetRound = roundNo;
        }
        // 快路径：按 (task_id, round_no) 单行查轮次表，不查结果表（4.5 / H17）
        MiningTaskRoundDO round = targetRound == 0 ? null
                : miningTaskRoundRepository.selectByTaskAndRound(id, targetRound);
        vo.setLatestRound(round == null ? null : toRoundVO(round, true));
        return vo;
    }

    @Override
    public MiningTaskClipPageRespVO pageClips(Long id, Integer roundNo, int pageNum, int pageSize) {
        MiningTaskDO task = requireTask(id);
        if (pageNum < 1) {
            pageNum = 1;
        }
        if (pageSize < 1) {
            pageSize = 20;
        }
        if (pageSize > 1000) {
            pageSize = 1000;
        }
        // roundNo 可选：传则须在 1~total_rounds 范围内（6.6 参数校验，30005）
        if (roundNo != null && (roundNo < 1
                || task.getTotalRounds() == null || roundNo > task.getTotalRounds())) {
            throw exception(ROUND_INVALID, task.getTotalRounds() == null ? 0 : task.getTotalRounds());
        }
        int limit = pageSize;
        int offset = (pageNum - 1) * pageSize;
        List<String> clipNos;
        long total;
        if (roundNo == null) {
            // 全部去重结果（跨轮次唯一后的任务维度全集）
            clipNos = miningTaskResultRepository.selectClipNosByTask(id, limit, offset);
            total = miningTaskResultRepository.countByTask(id);
        } else {
            // 截止该轮次的累计去重全量：round_no 记 clip 首次命中轮次 + (task_id, clip_no) 唯一 ⇒ round_no <= N 即并集；
            // 轮次串行执行、id 单调，前 N 轮的行恒为 id 前缀，分页期间跑新轮次也不会改变该轮次的结果
            clipNos = miningTaskResultRepository.selectClipNosByTaskUpToRound(id, roundNo, limit, offset);
            total = miningTaskResultRepository.countByTaskUpToRound(id, roundNo);
        }
        MiningTaskClipPageRespVO vo = new MiningTaskClipPageRespVO();
        vo.setClipNos(clipNos);
        vo.setPageNum(pageNum);
        vo.setPageSize(pageSize);
        vo.setTotal(total);
        vo.setTotalPages((total + pageSize - 1) / pageSize);
        return vo;
    }

    private MiningTaskDO requireTask(Long id) {
        MiningTaskDO task = miningTaskRepository.selectById(id);
        if (task == null) {
            throw exception(TASK_NOT_FOUND);
        }
        return task;
    }

    private MiningTaskRespVO toVO(MiningTaskDO task) {
        return toVO(task, List.of());
    }

    /**
     * 列表 VO 转换；rounds 为该任务全部轮次的精简信息（轮次/时间/总量/增量，6.5），
     * 任务未派发过（PENDING 轮次行未创建）时为空列表
     */
    private MiningTaskRespVO toVO(MiningTaskDO task, List<MiningTaskRoundDO> rounds) {
        MiningTaskRespVO vo = new MiningTaskRespVO();
        vo.setId(task.getId());
        vo.setTaskNo(task.getTaskNo());
        vo.setTaskName(task.getTaskName());
        vo.setRemark(task.getRemark());
        vo.setDailyRerun(task.getDailyRerun());
        vo.setStatus(task.getStatus());
        vo.setCreator(task.getCreator());
        vo.setTotalHitCount(task.getTotalHitCount());
        vo.setTotalRounds(task.getTotalRounds());
        vo.setLatestIncrementCount(task.getLatestIncrementCount());
        vo.setLastError(task.getLastError());
        vo.setRounds(rounds.stream().map(this::toRoundInfoVO).toList());
        vo.setConditionSnapshot(readSnapshot(task.getConditionSnapshot()));
        vo.setCreateTime(task.getCreateTime());
        vo.setUpdateTime(task.getUpdateTime());
        return vo;
    }

    /**
     * 轮次精简 VO 转换：仅轮次/时间/总量/增量，状态、页数、预览、错误信息等不在列表返回
     */
    private MiningTaskRoundInfoRespVO toRoundInfoVO(MiningTaskRoundDO round) {
        MiningTaskRoundInfoRespVO vo = new MiningTaskRoundInfoRespVO();
        vo.setRoundNo(round.getRoundNo());
        vo.setStartTime(round.getStartTime());
        vo.setEndTime(round.getEndTime());
        vo.setHitCount(round.getHitCount());
        vo.setIncrementCount(round.getIncrementCount());
        return vo;
    }

    private MiningTaskDetailRespVO toDetailVO(MiningTaskDO task, List<MiningTaskRoundDO> rounds) {
        MiningTaskDetailRespVO vo = new MiningTaskDetailRespVO();
        vo.setId(task.getId());
        vo.setTaskNo(task.getTaskNo());
        vo.setTaskName(task.getTaskName());
        vo.setRemark(task.getRemark());
        vo.setDailyRerun(task.getDailyRerun());
        vo.setStatus(task.getStatus());
        vo.setCreator(task.getCreator());
        vo.setTotalHitCount(task.getTotalHitCount());
        vo.setTotalRounds(task.getTotalRounds());
        vo.setLatestIncrementCount(task.getLatestIncrementCount());
        vo.setLastError(task.getLastError());
        vo.setConditionSnapshot(readSnapshot(task.getConditionSnapshot()));
        vo.setRounds(rounds.stream().map(this::toRoundVO).toList());
        vo.setCreateTime(task.getCreateTime());
        vo.setUpdateTime(task.getUpdateTime());
        return vo;
    }

    private MiningTaskRoundRespVO toRoundVO(MiningTaskRoundDO round) {
        return toRoundVO(round, false);
    }

    /**
     * 轮次 VO 转换；withPreview=true 仅用于 6.3 最新轮次接口（4.5），
     * 6.4 详情历史轮次不携带 incrementPreview（体积大，控制响应体）
     */
    private MiningTaskRoundRespVO toRoundVO(MiningTaskRoundDO round, boolean withPreview) {
        MiningTaskRoundRespVO vo = new MiningTaskRoundRespVO();
        vo.setRoundNo(round.getRoundNo());
        vo.setStatus(round.getStatus());
        vo.setHitCount(round.getHitCount());
        vo.setIncrementCount(round.getIncrementCount());
        vo.setPageCount(round.getPageCount());
        vo.setStartTime(round.getStartTime());
        vo.setEndTime(round.getEndTime());
        vo.setErrorMsg(round.getErrorMsg());
        if (withPreview) {
            vo.setIncrementPreview(parsePreview(round.getIncrementPreview()));
        }
        return vo;
    }

    /**
     * 增量预览 JSON 数组 → List；损坏数据防御性返回空列表（预览不影响主数据）
     */
    private List<String> parsePreview(String previewJson) {
        if (previewJson == null || previewJson.isBlank()) {
            return List.of();
        }
        try {
            return objectMapper.readValue(previewJson, new TypeReference<List<String>>() {
            });
        } catch (JsonProcessingException e) {
            log.warn("[mining-task][预览] 解析失败: {}", previewJson, e);
            return List.of();
        }
    }

    /**
     * C2 规则生成 task_no：MT + yyyyMMddHHmmss + 3 位随机数；
     * uk_mining_task_no 唯一索引兜底，极小概率碰撞时重试（至多 3 次）
     */
    private String generateTaskNo() {
        for (int i = 0; i < TASK_NO_RETRY; i++) {
            String taskNo = "MT" + LocalDateTime.now().format(TASK_NO_FMT)
                    + String.format("%03d", ThreadLocalRandom.current().nextInt(1000));
            if (miningTaskRepository.selectByTaskNo(taskNo) == null) {
                return taskNo;
            }
        }
        throw new IllegalStateException("生成任务编号失败（连续冲突）");
    }

    private String writeSnapshot(MiningTaskConditionSnapshotReqVO condition) {
        try {
            return objectMapper.writeValueAsString(condition);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("条件快照序列化失败", e);
        }
    }

    private JsonNode readSnapshot(String snapshotJson) {
        if (snapshotJson == null || snapshotJson.isBlank()) {
            return objectMapper.createObjectNode();
        }
        try {
            return objectMapper.readTree(snapshotJson);
        } catch (JsonProcessingException e) {
            // 快照入库时已序列化成功，读到异常说明数据被外部篡改，按解析失败处理
            throw new IllegalStateException("条件快照解析失败: " + e.getMessage(), e);
        }
    }
}
