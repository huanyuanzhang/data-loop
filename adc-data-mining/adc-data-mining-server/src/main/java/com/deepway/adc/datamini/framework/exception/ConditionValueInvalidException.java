package com.deepway.adc.datamini.framework.exception;

/**
 * 标签条件区间值非法（NUMBER 区间查询 A+B 方案 fail-closed 保险丝）。
 * <p>
 * builder 渲染区间值时归一/校验失败抛出（绝不 {@code return null} 静默丢条件——丢条件的
 * 后果是结果集偏大而非报错，排查成本极高）。经三层联动保证错误语义不丢失：
 * <ol>
 *   <li>数据源层豁免：{@code AbstractDataSourceAdapter.query()/count()} 原样重抛——不
 *       {@code recordResult(false)}（参数错误不污染熔断计数）、不转 errorMsg
 *       （不被归一化为 source_unavailable 10005 误重试）</li>
 *   <li>执行器透传：{@code QueryExecutor} 的 execute / executeAppointPlan / executeGuarded /
 *       executeGuardedParallel 识别后重抛，不转 SourceQueryResult.error / GuardedResult.error</li>
 *   <li>引擎入口归一：{@code QueryEngineImpl} 捕获后归为确定性错误 20006（查询）/ 30007（分布统计）</li>
 * </ol>
 * message 为定位明细（如 {@code tag_ego_speed 的 value.min(10) 不能大于 value.max(1)}），
 * 不含错误码文案前缀，由对外落点套用 {@code 标签条件区间值非法：{}} 模板。
 * <p>
 * 调度链路的内部控制流异常（正常流量由引擎入口预检 100% 拦截，此异常仅在调用点绕过预检时兜底），
 * 不越过 Service 边界，因此不走 ServiceException。
 */
public class ConditionValueInvalidException extends RuntimeException {

    public ConditionValueInvalidException(String message) {
        super(message);
    }
}
