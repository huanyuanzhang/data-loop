package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.enums.TaggerTaskStatusEnum;
import com.deepway.adc.datamini.repository.TaggerTaggingTaskRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * 攒批实例窗口状态事务服务（§5.3 并发防护）。
 * <p>
 * 关窗 / 重开以独立事务立即提交（跨 bean 调用保证 REQUIRES_NEW 代理生效），
 * 不随发起主流程长事务（含平台调用，秒级）延迟可见：关窗提交后
 * {@link com.deepway.adc.datamini.repository.TaggerClipTagGapRepository#claim} 的
 * EXISTS(READY) 守卫即刻生效，后续归入自动改投新建实例，不会滞留已关实例。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class TaggerTaskStateTxService {

    private final TaggerTaggingTaskRepository taggingTaskRepository;

    /**
     * 关窗：CAS READY→RUNNING（独立事务提交）。返回 false = 已被并发线程关窗。
     */
    @Transactional(rollbackFor = Exception.class, propagation = Propagation.REQUIRES_NEW)
    public boolean closeReadyWindow(Long taskId) {
        int closed = taggingTaskRepository.updateStatusCas(taskId, TaggerTaskStatusEnum.READY.name(),
                TaggerTaskStatusEnum.RUNNING.name());
        if (closed > 0) {
            log.info("[TaggerTaskStateTxService] 攒批窗口已关窗, taskId={}", taskId);
        }
        return closed > 0;
    }

    /**
     * 补偿重开：CAS RUNNING→READY（独立事务提交，发起主流程异常回滚不影响本状态）。
     * 缺口仍归集在实例上，交由超时兜底 / 人工触发重新发起；平台按幂等键去重，重发安全（§5.3）。
     */
    @Transactional(rollbackFor = Exception.class, propagation = Propagation.REQUIRES_NEW)
    public void reopenWindow(Long taskId) {
        taggingTaskRepository.updateStatusCas(taskId, TaggerTaskStatusEnum.RUNNING.name(),
                TaggerTaskStatusEnum.READY.name());
    }
}
