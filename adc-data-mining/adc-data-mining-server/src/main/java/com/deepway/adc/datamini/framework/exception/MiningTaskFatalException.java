package com.deepway.adc.datamini.framework.exception;

/**
 * 挖掘任务确定性失败（设计文档 4.7）— 不重试
 * <p>
 * 形态拒绝（20004/20005）、dt 缺失（missing_collect_time）、快照反序列化失败等「重试也不会变好」
 * 的错误归此类：消费端捕获后直接置 FAILED 并返回 SUCCESS（不重投）。
 * <p>
 * 调度链路的内部控制流异常，不越过 Service 边界、调用方不可见，因此不走 ServiceException；
 * 对外失败一律用 {@link com.deepway.adc.framework.common.exception.ServiceException} + 错误码。
 */
public class MiningTaskFatalException extends RuntimeException {

    public MiningTaskFatalException(String message) {
        super(message);
    }

    public MiningTaskFatalException(String message, Throwable cause) {
        super(message, cause);
    }
}
