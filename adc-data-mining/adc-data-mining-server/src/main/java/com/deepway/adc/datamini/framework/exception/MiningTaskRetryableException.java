package com.deepway.adc.datamini.framework.exception;

/**
 * 挖掘任务可重试失败（设计文档 4.7）— 消费失败重投 + 业务计数（max-retry）
 * <p>
 * 熔断开启（10006）、查询超时（10003）、源异常（10005/10004）等源侧抖动归此类：
 * 消费端返回 FAILURE 触发 MQ 重投，投递次数超过 {@code max-retry} 后置 FAILED。
 * <p>
 * 调度链路的内部控制流异常，不越过 Service 边界、调用方不可见，因此不走 ServiceException；
 * 对外失败一律用 {@link com.deepway.adc.framework.common.exception.ServiceException} + 错误码。
 */
public class MiningTaskRetryableException extends RuntimeException {

    public MiningTaskRetryableException(String message) {
        super(message);
    }

    public MiningTaskRetryableException(String message, Throwable cause) {
        super(message, cause);
    }
}
