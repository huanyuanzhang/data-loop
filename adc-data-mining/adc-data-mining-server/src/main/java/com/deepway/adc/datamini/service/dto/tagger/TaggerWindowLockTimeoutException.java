package com.deepway.adc.datamini.service.dto.tagger;

/**
 * 攒批窗口锁获取超时（强锁重试耗尽）。
 * <p>
 * 瞬态异常，不落业务错误码：MQ 消费侧按非确定性异常重投
 * （{@link com.deepway.adc.datamini.mq.consumer.ClipCreatedConsumer} RuntimeException 分支），
 * 调度器侧单实例失败不影响其余实例、下轮重试，事件 / 缺口全程幂等可重放。
 */
public class TaggerWindowLockTimeoutException extends RuntimeException {

    public TaggerWindowLockTimeoutException(String message) {
        super(message);
    }
}
