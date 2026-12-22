package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.controller.vo.tagger.TaggerErrorCodes;
import com.deepway.adc.datamini.dal.dataobject.ClipDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerTaggingTaskDO;
import com.deepway.adc.datamini.enums.ProcessStatusEnum;
import com.deepway.adc.datamini.repository.ClipRepository;
import com.deepway.adc.datamini.repository.TaggerClipTagGapRepository;
import com.deepway.adc.datamini.repository.TaggerTaggingTaskRepository;
import com.deepway.adc.datamini.service.dto.tagger.RequirementMatchItem;
import com.deepway.adc.datamini.service.support.TaggerAccumulateWindowLock;
import com.deepway.adc.framework.common.exception.ServiceException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.List;

/**
 * 实时打标缺口服务（设计文档 §5.3 事件驱动最小闭环的入口，模块 C）
 * <p>
 * ClipCreated 事件处理主流程（全部幂等，事件可重放）：
 * <ol>
 *   <li>判定引擎：clip 应被哪些 (tagger, 目标版本) 打标（对照账本达成态剔除已成功执行的）</li>
 *   <li>缺口写入：insertIgnore（UK(clip_no, tagger_id) 兜底重复事件），独立事务先提交</li>
 *   <li>攒批归入：找/建 READY 实例行（全局至多一个，部分唯一索引兜底）→ CAS 认领，
 *       窗口锁内独立事务、提交先于锁释放（§5.3，与关窗发起互斥）</li>
 *   <li>触发判定：已归入数 ≥ N（行上 batch_size）→ 触发发起（超时 T 由调度器兜底）</li>
 * </ol>
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class RealtimeGapService {

    private final ClipRepository clipRepository;
    private final TaggerClipTagGapRepository clipTagGapRepository;
    private final TaggerTaggingTaskRepository taggingTaskRepository;
    private final TaggerGapLedgerService gapLedgerService;
    private final TaggerAccumulateWindowLock accumulateWindowLock;
    private final TaggerDispatchService taggerDispatchService;

    /**
     * ClipCreated 事件处理入口（MQ 消费者 / 补发接口调用）
     * <p>
     * 事务边界：缺口写入与认领各自独立事务先提交（{@link TaggerGapLedgerService}，
     * 缺口是事实，不随发起失败回滚）；认领段在攒批窗口锁内执行，与关窗发起互斥（§5.3）；
     * 触发发起自带事务（dispatchService）。
     */
    public void onClipCreated(String clipNo) {
        // clip 属性查询不入事务（只读），不存在时抛 CLIP_NOT_FOUND 由调用方决定重试策略
        ClipDO clip = clipRepository.selectClipByClipNo(clipNo);
        if (clip == null) {
            log.error("[RealtimeGapService] clip 不存在: {}", clipNo);
            return;
        }
        LocalDateTime clipCreatedAt = toLocalDateTime(clip.getCreateTime());
        // Step 1-2：判定 + 缺口写入（独立事务，先提交）
        List<RequirementMatchItem> pending = gapLedgerService.recordGaps(clip, clipCreatedAt);
        if (pending.isEmpty()) {
            return;
        }
        // Step 3：攒批归入认领（窗口锁内独立事务：提交先于锁释放，关窗快照必含本批缺口）
        Long readyTaskId = accumulateWindowLock.executeLocked(
                () -> gapLedgerService.claimIntoOpenTask(clip.getClipNo(), pending));

        // Step 4：触发判定与发起（认领成功的 gap 数达到 N）
        if (readyTaskId != null) {
            long claimedClips = clipTagGapRepository.countByTaskId(readyTaskId);
            TaggerTaggingTaskDO task = taggingTaskRepository.selectById(readyTaskId);
            if (task != null && task.getBatchSize() != null && claimedClips >= task.getBatchSize()) {
                log.info("[RealtimeGapService] 攒批攒满 clips={}, batchSize={}, taskId={}, 触发发起", claimedClips, task.getBatchSize(), readyTaskId);
                taggerDispatchService.dispatchInstance(readyTaskId);
            }
        }
    }

    private static LocalDateTime toLocalDateTime(Instant instant) {
        if (instant == null) {
            return null;
        }
        return LocalDateTime.ofInstant(instant, ZoneId.systemDefault());
    }
}
