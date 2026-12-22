package com.deepway.adc.data.collection.enums.trigger;

import com.baomidou.mybatisplus.annotation.EnumValue;
import com.fasterxml.jackson.annotation.JsonValue;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * Trigger 配置发布批次状态枚举。
 * <p>
 * 状态按发布阶段成对存在：批次先在灰度阶段流转（灰度中 → 灰度成功/失败/暂停/超时），
 * 只有灰度成功的批次才能进入正式阶段，随后在正式阶段重新流转一遍同构状态。
 */
@Getter
@AllArgsConstructor
@Schema(description = "Trigger配置发布批次状态枚举")
public enum TriggerConfigReleaseStatus {

    GRAY_RUNNING("gray_running", "灰度中", TriggerConfigReleasePhase.GRAY),
    GRAY_SUCCESS("gray_success", "灰度成功", TriggerConfigReleasePhase.GRAY),
    GRAY_FAILED("gray_failed", "灰度失败", TriggerConfigReleasePhase.GRAY),
    GRAY_PAUSED("gray_paused", "灰度暂停", TriggerConfigReleasePhase.GRAY),
    GRAY_TIMEOUT("gray_timeout", "灰度超时", TriggerConfigReleasePhase.GRAY),
    FORMAL_RUNNING("formal_running", "正式发布中", TriggerConfigReleasePhase.FORMAL),
    FORMAL_SUCCESS("formal_success", "正式发布成功", TriggerConfigReleasePhase.FORMAL),
    FORMAL_FAILED("formal_failed", "正式发布失败", TriggerConfigReleasePhase.FORMAL),
    FORMAL_PAUSED("formal_paused", "正式发布暂停", TriggerConfigReleasePhase.FORMAL),
    FORMAL_TIMEOUT("formal_timeout", "正式发布超时", TriggerConfigReleasePhase.FORMAL),
    ROLLBACK_RUNNING("rollback_running", "回滚中", TriggerConfigReleasePhase.ROLLBACK),
    ROLLBACK_SUCCESS("rollback_success", "回滚成功", TriggerConfigReleasePhase.ROLLBACK),
    ROLLBACK_FAILED("rollback_failed", "回滚失败", TriggerConfigReleasePhase.ROLLBACK),
    ROLLBACK_TIMEOUT("rollback_timeout", "回滚超时", TriggerConfigReleasePhase.ROLLBACK),
    FINISHED("finished", "发布结束", null);

    @EnumValue
    @JsonValue
    private final String code;

    private final String desc;

    private final TriggerConfigReleasePhase phase;

    public static TriggerConfigReleaseStatus running(TriggerConfigReleasePhase phase) {
        return switch (phase) {
            case FORMAL -> FORMAL_RUNNING;
            case ROLLBACK -> ROLLBACK_RUNNING;
            default -> GRAY_RUNNING;
        };
    }

    public static TriggerConfigReleaseStatus success(TriggerConfigReleasePhase phase) {
        return switch (phase) {
            case FORMAL -> FORMAL_SUCCESS;
            case ROLLBACK -> ROLLBACK_SUCCESS;
            default -> GRAY_SUCCESS;
        };
    }

    public static TriggerConfigReleaseStatus failed(TriggerConfigReleasePhase phase) {
        return switch (phase) {
            case FORMAL -> FORMAL_FAILED;
            case ROLLBACK -> ROLLBACK_FAILED;
            default -> GRAY_FAILED;
        };
    }

    public static TriggerConfigReleaseStatus paused(TriggerConfigReleasePhase phase) {
        if (phase == TriggerConfigReleasePhase.ROLLBACK) {
            throw new IllegalStateException("回滚阶段不支持暂停");
        }
        return phase == TriggerConfigReleasePhase.FORMAL ? FORMAL_PAUSED : GRAY_PAUSED;
    }

    public static TriggerConfigReleaseStatus timeout(TriggerConfigReleasePhase phase) {
        return switch (phase) {
            case FORMAL -> FORMAL_TIMEOUT;
            case ROLLBACK -> ROLLBACK_TIMEOUT;
            default -> GRAY_TIMEOUT;
        };
    }

    /**
     * 批次当前阶段仍在下发中，可以继续推进下一辆车。
     */
    public boolean isRunning() {
        return this == GRAY_RUNNING || this == FORMAL_RUNNING || this == ROLLBACK_RUNNING;
    }

    public boolean isPaused() {
        return this == GRAY_PAUSED || this == FORMAL_PAUSED;
    }

    public boolean isTimeout() {
        return this == GRAY_TIMEOUT || this == FORMAL_TIMEOUT;
    }

}
