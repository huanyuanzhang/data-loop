package com.deepway.adc.datamini.enums;

import lombok.AllArgsConstructor;
import lombok.Getter;

import java.util.Arrays;

/**
 * 标签结果来源枚举，对应 infra_tag_result.source。
 *
 * <p>放在 api 模块：mining 内部校验与列表展示可直接引用，外部服务通过 RPC 写标签结果时也能用同一份取值，避免各处硬编码字符串。</p>
 */
@Getter
@AllArgsConstructor
public enum TagResultSourceEnum {

    /** 页面人工打标。 */
    MANUAL("MANUAL", "人工"),
    /** 规则引擎产出。 */
    RULE("RULE", "规则"),
    /** 模型推理产出。 */
    AI("AI", "AI"),
    /** 外部数据批量导入。 */
    IMPORT("IMPORT", "导入"),
    /** 挖掘任务产出。 */
    MINING("MINING", "挖掘"),
    /** 数据侧人工打标：数采 CLIP 自动打标链路独占来源，重匹配「先删后写」只删这一来源的结果。 */
    DC_MANUAL("DC_MANUAL", "数采人工打标"),
    /** 数采历史人工打标：历史 Excel 打标记录导入后匹配产出，与在线链路来源区分开。 */
    DC_HISTORY_MANUAL("DC_HISTORY_MANUAL", "数采历史人工打标"),

    TOPIC("TOPIC", "TOPIC"),
    AUTOLABEL("AUTOLABEL", "自动标注"),
    ;


    private final String code;
    private final String name;

    /** 按 code 解析枚举，找不到返回 null 由调用方转错误码。 */
    public static TagResultSourceEnum of(String code) {
        return Arrays.stream(values()).filter(source -> source.code.equals(code)).findFirst().orElse(null);
    }
}
