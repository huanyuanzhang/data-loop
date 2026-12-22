package com.deepway.adc.datamini.enums;

import lombok.AllArgsConstructor;
import lombok.Getter;

import java.util.Arrays;

/**
 * 挖掘任务运行状态（C1）。
 * <p>
 * mining_task.status 与 mining_task_round.status 都是 VARCHAR，值域就是本枚举的 value，
 * 两张表共用同一套状态语义，所以不再单开轮次状态枚举。列类型没有按规范 §6.1 改成
 * xx_status INTEGER 数值枚举——那要动 DDL 加存量数据迁移，不在本轮范围。
 */
@Getter
@AllArgsConstructor
public enum MiningTaskStatusEnum {

    /** 待派发（创建/重跑后进入待调度队列）。 */
    PENDING("PENDING", "待派发"),

    /** 执行中（调度器派发 CAS 置位）。 */
    RUNNING("RUNNING", "执行中"),

    /** 成功（末页收尾完成）。 */
    SUCCESS("SUCCESS", "成功"),

    /** 失败（重试耗尽/确定性错误/游标异常/看护回收/派发超限）。 */
    FAILED("FAILED", "失败");

    private final String value;
    private final String description;

    /**
     * 判断给定字符串是否落在本枚举的值域内。
     *
     * @param value 外部传入的状态串
     * @return 合法返回 true
     */
    public static boolean isValid(String value) {
        return Arrays.stream(values()).anyMatch(item -> item.getValue().equals(value));
    }
}
