package com.deepway.adc.datamini.service.impl;

import com.deepway.adc.datamini.dal.dataobject.MiningTaskDO;
import com.deepway.adc.datamini.repository.MiningTaskRepository;
import com.deepway.adc.datamini.repository.MiningTaskResultRepository;
import com.deepway.adc.datamini.repository.MiningTaskRoundRepository;
import com.deepway.adc.datamini.config.MiningTaskProperties;
import com.deepway.adc.datamini.service.MiningTaskExecutionTxService;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.validation.annotation.Validated;

import java.util.List;

/**
 * 挖掘任务执行事务方法实现（设计文档 5.4 事务边界）。
 * <p>
 * 独立 bean 承载事务方法，避免执行器内自调用导致 {@code @Transactional} 代理失效。
 */
@Service
@Validated
@Slf4j
public class MiningTaskExecutionTxServiceImpl implements MiningTaskExecutionTxService {

    @Resource
    private MiningTaskResultRepository miningTaskResultRepository;
    @Resource
    private MiningTaskRoundRepository miningTaskRoundRepository;
    @Resource
    private MiningTaskRepository miningTaskRepository;
    @Resource
    private MiningTaskProperties miningTaskProperties;
    @Resource
    private ObjectMapper objectMapper;

    /**
     * 结果表批量插入 + 轮次行累加与心跳 + 增量预览追加，同一事务。
     */
    @Override
    @Transactional(rollbackFor = Exception.class)
    public void insertPageAndAccumulate(Long taskId, int roundNo, List<String> batch, String nextCursor) {
        List<String> newClipNos = List.of();
        // 空列表短路：IN () 是非法语法，foreach 退化会全表扫（H10）
        if (!batch.isEmpty()) {
            newClipNos = miningTaskResultRepository.insertIgnoreReturning(taskId, roundNo, batch);
        }
        miningTaskRoundRepository.accumulate(taskId, roundNo, batch.size(), newClipNos.size(), nextCursor);
        appendPreviewIfNotFull(taskId, roundNo, newClipNos);
    }

    /**
     * 轮次行 CAS 收尾 + 任务表汇总，同一事务；CAS 影响 0 行表示已被重复消息收尾。
     */
    @Override
    @Transactional(rollbackFor = Exception.class)
    public boolean finishRound(Long taskId, int roundNo, long roundIncrement) {
        int affected = miningTaskRoundRepository.finishSuccess(taskId, roundNo);
        if (affected == 0) {
            // 本轮已被收尾（重复消息/并发），「只累加一次」的关键抢占点（4.3 步骤 2）
            log.info("[mining-task][收尾] 轮次已收尾跳过汇总 taskId={} roundNo={}", taskId, roundNo);
            return false;
        }
        if (miningTaskProperties.isStrictCountOnFinish()) {
            // Q14 可配开关（默认 false）：任务表 total_hit_count 收敛为结果表 COUNT(*)
            // （含失败轮次残留行，H7 口径）；差额可为负，复用增量语义下探
            MiningTaskDO task = miningTaskRepository.selectById(taskId);
            long total = miningTaskResultRepository.countByTaskForStrict(taskId);
            long base = task == null || task.getTotalHitCount() == null ? 0L : task.getTotalHitCount();
            miningTaskRepository.finishSuccess(taskId, roundNo, total - base);
        } else {
            miningTaskRepository.finishSuccess(taskId, roundNo, roundIncrement);
        }
        return true;
    }

    /**
     * 轮次行 + 任务行双 CAS 置 FAILED，同一事务。
     */
    @Override
    @Transactional(rollbackFor = Exception.class)
    public void failTask(Long taskId, int roundNo, String reason) {
        miningTaskRoundRepository.finishFailed(taskId, roundNo, reason);
        miningTaskRepository.finishFailed(taskId, roundNo, reason);
    }

    /**
     * 增量预览追加（D7）：仅当有真实新增时执行；SQL 单条 UPDATE 原子判断
     * jsonb_array_length &lt; max-size 才拼接，写满后不再追加。clipNo 由服务端生成，
     * 不含引号等特殊字符，Jackson 序列化保证 JSON 数组语法正确。
     */
    private void appendPreviewIfNotFull(Long taskId, int roundNo, List<String> newClipNos) {
        if (newClipNos.isEmpty()) {
            return;
        }
        try {
            String previewJson = objectMapper.writeValueAsString(newClipNos);
            miningTaskRoundRepository.appendPreview(taskId, roundNo, previewJson, miningTaskProperties.getIncrementPreviewSize());
        } catch (JsonProcessingException e) {
            // 序列化 List<String> 理论不会失败；防御性处理，预览失败不影响主链路
            log.error("[mining-task][预览] 序列化失败 taskId={} roundNo={}", taskId, roundNo, e);
        }
    }
}
