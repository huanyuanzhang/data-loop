package com.deepway.adc.system.enums.open;

import lombok.AllArgsConstructor;
import lombok.Getter;

import java.util.Arrays;

/**
 * API 发布状态。API 不允许删除，下线即下架，
 * 三态编号从 1 起，草稿与已下架可区分（布尔语义下两者都是 0，无法辨别）
 */
@Getter
@AllArgsConstructor
public enum PublishedStatusEnum {

    DRAFT(1, "草稿，从未发布，不可被调用"),
    PUBLISHED(2, "已发布，可被授权应用调用"),
    UNPUBLISHED(3, "已下架，发布后撤回，不可被调用");

    private final Integer value;
    private final String description;

    public static PublishedStatusEnum parse(Integer value) {
        return Arrays.stream(values())
                .filter(item -> item.value.equals(value))
                .findFirst()
                .orElse(null);
    }

}
