package com.deepway.adc.datamini.service.support;

import com.deepway.adc.datamini.controller.vo.clip.ClipQueryReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipQueryRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ErrorInfoRespVO;
import com.deepway.adc.datamini.controller.vo.clip.PageReqVO;
import com.deepway.adc.datamini.controller.vo.clip.TimeRangeReqVO;
import com.deepway.adc.datamini.controller.vo.mining.MiningTaskConditionSnapshotReqVO;
import com.deepway.adc.datamini.enums.ClipQuerySourceEnum;
import com.deepway.adc.datamini.enums.MiningTaskStatusEnum;
import com.deepway.adc.datamini.enums.MiningTaskTriggerTypeEnum;
import com.deepway.adc.datamini.enums.DirectionEnum;
import com.deepway.adc.datamini.enums.QueryEngineErrorCodeEnum;
import com.deepway.adc.datamini.dal.dataobject.MiningTaskDO;
import com.deepway.adc.datamini.dal.dataobject.MiningTaskRoundDO;
import com.deepway.adc.datamini.repository.MiningTaskRepository;
import com.deepway.adc.datamini.repository.MiningTaskRoundRepository;
import com.deepway.adc.datamini.config.MiningTaskProperties;
import com.deepway.adc.datamini.framework.exception.MiningTaskFatalException;
import com.deepway.adc.datamini.framework.exception.MiningTaskRetryableException;
import com.deepway.adc.datamini.service.MiningTaskExecutionTxService;
import com.deepway.adc.datamini.service.adapter.tagging.DtRangeResolver;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.time.LocalDate;
import java.util.List;
import java.util.Objects;
import com.deepway.adc.datamini.mq.message.MiningTaskMessage;
import com.deepway.adc.datamini.mq.producer.MiningTaskProducer;

/**
 * 挖掘任务执行器（设计文档 4.2 伪代码）— 逐页链式驱动
 * <p>
 * 消费端桥接入口：{@link #executeOnePage} 完成「状态校验 → 快照还原 → 引擎查询 → 页级落库
 * （事务方法）→ 三重终止判定」；可重试错误抛出由消费端决定重投或置 FAILED，确定性错误
 * 抛 {@link MiningTaskFatalException}，快照反序列化失败同归确定性。
 * <p>
 * 末页收尾成功（任务置 SUCCESS）且事务提交后，事务外触发任务完成钉钉通知（Q2）。
 */
@Slf4j
@Component
public class MiningTaskExecutor {

    @Resource
    private MiningTaskRepository miningTaskRepository;
    @Resource
    private MiningTaskRoundRepository miningTaskRoundRepository;
    @Resource
    private MiningTaskExecutionTxService txService;
    @Resource
    private MiningTaskProperties miningTaskProperties;
    @Resource
    private MiningTaskProducer miningTaskProducer;
    @Resource
    private QueryEngine queryEngine;
    @Resource
    private DtRangeResolver dtRangeResolver;
    @Resource
    private ObjectMapper objectMapper;
    @Resource
    private MiningTaskDingTalkNotifier dingTalkNotifier;

    /**
     * 执行单页（4.2）：消费端每收到一条消息调用一次；不匹配的过期消息静默忽略（不重投）。
     */
    public void executeOnePage(MiningTaskMessage msg) {
        PageOutcome outcome = executePageInternal(msg);
        if (outcome.hasNext()) {
            miningTaskProducer.sendNextPage(msg.taskId(), msg.roundNo(), outcome.nextCursor(), msg.batchNo() + 1);
        }
    }

    /**
     * 直连全量执行（不走 MQ）：调度器派发后直接遍历全部页并走业务逻辑（4.1.1 步骤 4 变体）；
     * MQ 链式路径 {@link #executeOnePage} 保留，切回时仅需恢复调度器调用。
     * 可重试错误本地重试（次数对齐 max-retry），确定性错误与重试耗尽置 FAILED。
     *
     * @return true = 本轮正常收尾（SUCCESS）；false = 失败收尾（FAILED，原因已落库）
     */
    public boolean executeAllPages(MiningTaskDO task) {
        String triggerType = MiningTaskTriggerTypeEnum.ofRound(task.getTotalRounds()).getValue();
        MiningTaskMessage msg = MiningTaskMessage.first(task.getId(), task.getTotalRounds(), triggerType);
        int retry = 0;
        while (true) {
            try {
                PageOutcome outcome = executePageInternal(msg);
                if (!outcome.hasNext()) {
                    return true;
                }
                // 本地续页（等价 MQ 链式驱动的 sendNextPage，仅推进消息游标）
                msg = new MiningTaskMessage(task.getId(), task.getTotalRounds(),
                        outcome.nextCursor(), msg.batchNo() + 1, triggerType);
                retry = 0;
            } catch (MiningTaskFatalException e) {
                // 确定性错误（形态拒绝/dt 缺失/快照损坏）：直接 FAILED，不重试（4.7）
                failTask(msg, e.getMessage());
                return false;
            } catch (RuntimeException e) {
                // 可重试错误（熔断/超时/源异常）：本地重试同一页（cursor/batchNo 不变），
                // 次数对齐 MQ 重投语义（4.7 / C11）
                if (++retry > miningTaskProperties.getMaxRetry()) {
                    failTask(msg, "direct retry exhausted: " + e.getMessage());
                    return false;
                }
                log.warn("[mining-task][直连执行] 可重试失败(第{}次) taskId={} roundNo={} batchNo={}, 本地重试",
                        retry, msg.taskId(), msg.roundNo(), msg.batchNo(), e);
            }
        }
    }

    /**
     * 单页执行核心（4.2 步骤 0~5，MQ 与直连路径共用）：状态校验 → 快照还原 → 引擎查询 →
     * 页级落库 → 三重终止判定；hasNext=false 表示本轮已收尾或已失败（终止动作已在本方法内完成）。
     */
    private PageOutcome executePageInternal(MiningTaskMessage msg) {
        // 0. 状态与轮次校验（防旧消息/乱序/重跑后的历史消息）
        MiningTaskDO task = miningTaskRepository.selectById(msg.taskId());
        if (task == null || !MiningTaskStatusEnum.RUNNING.getValue().equals(task.getStatus())
                || task.getTotalRounds() == null || task.getTotalRounds() != msg.roundNo()) {
            log.warn("[mining-task][执行] 忽略过期消息 taskId={} roundNo={} batchNo={} status={} totalRounds={}",
                    msg.taskId(), msg.roundNo(), msg.batchNo(),
                    task == null ? null : task.getStatus(), task == null ? null : task.getTotalRounds());
            return new PageOutcome(false, null);
        }
        int pageSize = miningTaskProperties.getPageSize();

        // 1. 还原快照 + 注入分页（pageNum 恒 1、endClipId=游标、sort 传 null，C3 / C7 / H9）；
        //    相对时间（days）以轮次行 startTime（派发时刻 = 执行当日）为基准物化为固定范围，
        //    同一轮内每页范围一致（跨午夜不漂移）；轮次行缺失时退回当前日（防御）
        MiningTaskRoundDO round = miningTaskRoundRepository.selectByTaskAndRound(msg.taskId(), msg.roundNo());
        LocalDate baseDate = round == null || round.getStartTime() == null
                ? LocalDate.now() : round.getStartTime().toLocalDate();
        ClipQueryReqVO request = restoreRequest(task.getConditionSnapshot(), msg.cursor(), pageSize, baseDate);

        // 2. 引擎查询（引擎不抛异常，错误在 errors 里；确定性 → Fatal，其余 → Retryable）
        ClipQueryRespVO resp = queryEngine.execute(request);
        if (resp.getErrors() != null && !resp.getErrors().isEmpty()) {
            throw classifyError(resp.getErrors());
        }

        // 3. 提取 clipNo（⚠️ getClipNo 不是 getClipId，H2；页内去重防同条 INSERT 重复键）
        List<String> batch = resp.getClips().stream()
                .map(ClipRespVO::getClipNo).filter(Objects::nonNull).distinct().toList();
        String nextCursor = resp.getPageInfo().getLastClipId();

        // 4. 页级落库（插入 + 轮次累加 + 心跳 + 预览，同一事务；提交后由本方法继续）
        txService.insertPageAndAccumulate(msg.taskId(), msg.roundNo(), batch, nextCursor);

        // 5. 三重终止判定（禁用 hasMore，C7 / H1）
        if (nextCursor != null && nextCursor.equals(msg.cursor())) {
            // 游标未推进：防原地打转，立即 FAILED 绝不发续页
            failTask(msg, "cursor not advanced: " + nextCursor);
            return new PageOutcome(false, null);
        }
        if (miningTaskProperties.getMaxPages() != null && msg.batchNo() >= miningTaskProperties.getMaxPages()) {
            // 页数硬上限（Q8 一期默认 null 不启用）
            failTask(msg, "exceed max-pages: " + miningTaskProperties.getMaxPages());
            return new PageOutcome(false, null);
        }
        boolean lastPage = batch.size() < pageSize || nextCursor == null;
        if (lastPage) {
            if (finishRound(msg)) {
                // 收尾事务已提交（任务已置 SUCCESS），事务外触发钉钉通知（Q2）
                sendFinishNotice(msg);
            }
            return new PageOutcome(false, null);
        }
        return new PageOutcome(true, nextCursor);
    }

    /** 单页执行结果：hasNext=true 时 nextCursor 为下一页游标（供续页使用） */
    private record PageOutcome(boolean hasNext, String nextCursor) {
    }

    /**
     * 轮次成功收尾（4.3）：先读轮次行统计（不扫结果表），再进事务做轮次行 CAS + 任务表汇总；
     * 返回 false = 轮次行缺失（防御）或已被重复消息收尾，不触发完成通知。
     */
    public boolean finishRound(MiningTaskMessage msg) {
        MiningTaskRoundDO round = miningTaskRoundRepository.selectByTaskAndRound(msg.taskId(), msg.roundNo());
        if (round == null) {
            // 理论不可能（派发事务同插轮次行）；防御处理，等待看护兜底
            log.error("[mining-task][收尾] 轮次行不存在 taskId={} roundNo={}", msg.taskId(), msg.roundNo());
            return false;
        }
        long incrementCount = round.getIncrementCount() == null ? 0L : round.getIncrementCount();
        return txService.finishRound(msg.taskId(), msg.roundNo(), incrementCount);
    }

    /**
     * 任务完成钉钉通知（Q2）：仅轮次 CAS 收尾成功（任务状态已置 SUCCESS）后调用；
     * 通知链路任何失败（开关关闭/收件人解析失败/发送异常）均降级为日志，不影响主链路。
     */
    private void sendFinishNotice(MiningTaskMessage msg) {
        try {
            dingTalkNotifier.sendTaskFinishNotice(msg.taskId(), msg.roundNo());
        } catch (Exception e) {
            log.error("[mining-task][钉钉通知] 通知触发异常 taskId={} roundNo={}", msg.taskId(), msg.roundNo(), e);
        }
    }

    /**
     * 轮次失败收尾（4.3.1）：双 CAS 置 FAILED；可被消费端重试耗尽、看护回收等复用（幂等）。
     */
    public void failTask(MiningTaskMessage msg, String reason) {
        log.error("[mining-task][失败收尾] taskId={} roundNo={} batchNo={} reason={}",
                msg.taskId(), msg.roundNo(), msg.batchNo(), reason);
        txService.failTask(msg.taskId(), msg.roundNo(), reason);
    }

    /**
     * 快照还原（3.4）：JSON → MiningTaskConditionSnapshotReqVO → ClipQueryReqVO；
     * 反序列化失败是确定性错误（4.7），直接 FAILED 不重试。
     * 相对时间 collectTime（days）在此物化为固定范围（以执行当日 baseDate 为终点），
     * 物化后的 start/end 快照与回显无关（快照仍存原 days，仅本次执行请求使用物化值）。
     */
    private ClipQueryReqVO restoreRequest(String snapshotJson, String cursor, int pageSize, LocalDate baseDate) {
        MiningTaskConditionSnapshotReqVO snapshot;
        try {
            snapshot = objectMapper.readValue(snapshotJson, MiningTaskConditionSnapshotReqVO.class);
        } catch (JsonProcessingException e) {
            throw new MiningTaskFatalException("条件快照反序列化失败: " + e.getMessage(), e);
        }
        PageReqVO page = new PageReqVO(1, pageSize, null, cursor, DirectionEnum.NEXT);
        TimeRangeReqVO collectTime = dtRangeResolver.materialize(snapshot.getCollectTime(), baseDate);
        return new ClipQueryReqVO(collectTime, null, snapshot.getMetadataFilter(), snapshot.getTagFilter(),
                null, page, null, ClipQuerySourceEnum.MINING_SEARCH);
    }

    /**
     * 错误分类（4.7）：确定性（形态拒绝 20004/20005、dt 缺失）→ Fatal；其余（熔断/超时/源异常）→ Retryable。
     */
    private RuntimeException classifyError(List<ErrorInfoRespVO> errors) {
        ErrorInfoRespVO first = errors.get(0);
        String code = first.getErrorCode();
        String message = first.getMessage();
        if (QueryEngineErrorCodeEnum.isDeterministic(code, message)) {
            return new MiningTaskFatalException("引擎确定性错误 " + code + ": " + message);
        }
        return new MiningTaskRetryableException("引擎可重试错误 " + code + ": " + message);
    }
}
