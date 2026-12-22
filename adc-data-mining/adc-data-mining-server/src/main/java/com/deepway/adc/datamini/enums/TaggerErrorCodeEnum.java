package com.deepway.adc.datamini.enums;

import lombok.Getter;

/**
 * 打标失败原因分类 error_code（设计文档 §3.4）。
 * <p>
 * P0 处理动作仅两类：保留缺口记 FAILED（无自动重试，人工 / P1 消化）或
 * ALREADY_TAGGED / EMPTY_SESSION 版本达标时视同覆盖删行；自动重试循环留给 P1（{@link #autoRetryable} 预留标注）。
 */
@Getter
public enum TaggerErrorCodeEnum {

    /** 版本号不一致（§6 防线①/② 拦截）：不入账 SUCCESS + P1 告警 */
    VERSION_MISMATCH(false, GapAction.KEEP_AS_FAILED),

    /** clip 信息不满足打标需要：永久性不可打，P0 记 FAILED 保留（DEAD 转移留 P1/P3） */
    CLIP_UNSUITABLE(false, GapAction.KEEP_AS_FAILED),

    /** 该 clip 已经打过了：按回调携带的实际版本判定，达标视同覆盖删行 */
    ALREADY_TAGGED(false, GapAction.DELETE_IF_VERSION_MATCHED),

    /** 无事可做（空 Session，未处理任何 Clip）：非真实失败，视同成功入账（error 原文留证），版本达标视同覆盖删行 */
    EMPTY_SESSION(false, GapAction.DELETE_IF_VERSION_MATCHED),

    /** 结果可信度不高：视同未打上（可自动重试类，P0 仍保留不自动重试） */
    LOW_CONFIDENCE(true, GapAction.KEEP_AS_FAILED),

    /** 平台侧找不到对应 clip：需数据补齐后人工处理 */
    CLIP_NOT_FOUND(false, GapAction.KEEP_AS_FAILED),

    /** 平台任务项/tagger_key 无效（未登记/平台侧不存在）：需修正绑定配置后人工处理 */
    TASK_KEY_INVALID(false, GapAction.KEEP_AS_FAILED),

    /** 其他执行失败（可自动重试类，P0 仍保留不自动重试） */
    OTHER(true, GapAction.KEEP_AS_FAILED);

    /** 动作归类 */
    public enum GapAction {
        /** 视同覆盖：版本达标则消解缺口（删行） */
        DELETE_IF_VERSION_MATCHED,
        /** 保留缺口记 FAILED（task_id 归集，人工 / P1 消化） */
        KEEP_AS_FAILED
    }

    /** 是否属可自动重试类（§8.4 重试策略与 error_code 分类对齐；P0 不实现自动重试循环） */
    private final boolean autoRetryable;

    /** P0 处理动作 */
    private final GapAction action;

    TaggerErrorCodeEnum(boolean autoRetryable, GapAction action) {
        this.autoRetryable = autoRetryable;
        this.action = action;
    }

    /**
     * 宽松解析回调 error_code：未识别的取值归入 OTHER（账本照实记录原始字符串）
     */
    public static TaggerErrorCodeEnum parse(String code) {
        if (code == null || code.isBlank()) {
            return OTHER;
        }
        for (TaggerErrorCodeEnum e : values()) {
            if (e.name().equalsIgnoreCase(code.trim())) {
                return e;
            }
        }
        return OTHER;
    }
}
