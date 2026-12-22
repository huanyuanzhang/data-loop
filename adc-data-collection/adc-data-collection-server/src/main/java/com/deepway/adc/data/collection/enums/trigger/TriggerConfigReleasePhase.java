package com.deepway.adc.data.collection.enums.trigger;

import com.baomidou.mybatisplus.annotation.EnumValue;
import com.fasterxml.jackson.annotation.JsonValue;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * Trigger 配置发布阶段枚举。
 * <p>
 * 同一个发布批次分两个阶段：先灰度（小范围车辆验证），灰度成功后才能进入正式发布。
 * 批次当前处于哪个阶段由 trigger_config_release.release_phase 决定，
 * 单车下发记录 trigger_config_delivery.release_phase 标记该记录属于哪个阶段。
 */
@Getter
@AllArgsConstructor
@Schema(description = "Trigger配置发布阶段枚举")
public enum TriggerConfigReleasePhase {

    GRAY("gray", "灰度"),
    FORMAL("formal", "正式"),
    ROLLBACK("rollback", "回滚");

    @EnumValue
    @JsonValue
    private final String code;

    private final String desc;

}