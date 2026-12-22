package com.deepway.adc.data.collection.enums.tagging;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 写入 mining {@code infra_tag_result} 时本链路固定的实体类型。
 *
 * <p>CLIP 侧替换结果时用 entity_type + entity_id + source 限定责任边界，
 * 结果来源统一引用 mining api 的 {@code TagResultSourceEnum}，跨服务共用一份取值，此处不再重复定义。</p>
 */
@Getter
@AllArgsConstructor
public enum TagResultWriteEnum {

    /** 被打标实体类型：CLIP。 */
    ENTITY_TYPE_CLIP("CLIP", "被打标实体类型");

    private final String code;
    private final String name;
}
