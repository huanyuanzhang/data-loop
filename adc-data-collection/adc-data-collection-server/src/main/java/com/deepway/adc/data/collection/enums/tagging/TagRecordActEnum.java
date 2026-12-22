package com.deepway.adc.data.collection.enums.tagging;

import lombok.AllArgsConstructor;
import lombok.Getter;

import java.util.Arrays;
import java.util.List;

/**
 * 打标记录批量操作类型。每种操作封装「允许的源状态」与「目标状态」，
 * 供 Service 统一校验，避免在业务代码里散落裸数字。
 */
@Getter
@AllArgsConstructor
public enum TagRecordActEnum {

    /** 确认：待筛选 → 已筛选，确认后参与匹配（但不即时触发匹配）。 */
    CONFIRM("confirm", "确认", List.of(TagRecordStatusEnum.PENDING), TagRecordStatusEnum.CONFIRMED),
    /** 撤回：已筛选 → 待筛选，撤回后不再参与后续匹配。 */
    WITHDRAW("withdraw", "撤回", List.of(TagRecordStatusEnum.CONFIRMED), TagRecordStatusEnum.PENDING),
    /** 作废：待筛选 / 已筛选 → 已作废。 */
    INVALIDATE("invalidate", "作废", List.of(TagRecordStatusEnum.PENDING, TagRecordStatusEnum.CONFIRMED), TagRecordStatusEnum.INVALID);

    private final String code;
    private final String name;
    /** 允许执行该操作的源状态集合。 */
    private final List<TagRecordStatusEnum> allowedFromStatuses;
    /** 操作后的目标状态。 */
    private final TagRecordStatusEnum targetStatus;

    /** 按前端传入的 action 字符串解析枚举，找不到返回 null 由调用方转错误码。 */
    public static TagRecordActEnum of(String code) {
        return Arrays.stream(values())
                .filter(act -> act.code.equals(code))
                .findFirst()
                .orElse(null);
    }
}
