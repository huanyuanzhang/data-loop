package com.deepway.adc.data.management.enums.dataset;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 标签统计排序方式（/tag-overview、/tag-key-details 通用）
 */
@Getter
@AllArgsConstructor
public enum TagStatSortEnum {

    /** 目录默认排序（外部接口返回顺序） */
    DEFAULT("default", "目录排序"),
    /** 按命中次数（clip_cnt）降序 */
    CLIP_CNT("clip_cnt", "命中次数"),
    /** 按缺口值（missing_cnt）降序 */
    MISSING_CNT("missing_cnt", "缺口值");

    private final String value;

    private final String desc;

    /**
     * 按接口入参解析；空值/非法值回退目录默认排序
     */
    public static TagStatSortEnum parse(String value) {
        for (TagStatSortEnum sort : values()) {
            if (sort.value.equals(value)) {
                return sort;
            }
        }
        return DEFAULT;
    }

}
