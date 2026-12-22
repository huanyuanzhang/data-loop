package com.deepway.adc.datamini.dal.mapper.tag.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * 标签编码 + 标签值组合条件（{@code infra_tag_result} 明细过滤）。
 * <p>
 * 标签结果明细批量链路（POST /clips/tagResults/by/clipNos/tagCode）把多个组合
 * 渲染为 OR 组（并集）一次下推；tagValue 为 null / 空串 / 纯空白时该组合不做值过滤。
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class TagCodeValue {

    /** 标签编码 */
    private String tagCode;

    /** 标签值；null / 空串 / 纯空白视为空，不做值过滤 */
    private String tagValue;
}