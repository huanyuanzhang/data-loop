package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * 上传规则引擎的生效周期，起止均为日期（yyyy-MM-dd），留空表示长期生效。
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Schema(description = "管理后台 - 上传规则引擎生效周期")
public class UploadRuleScheduleVO {

    @Schema(description = "生效开始日期（yyyy-MM-dd），留空表示不限")
    private String start;

    @Schema(description = "生效结束日期（yyyy-MM-dd），留空表示不限；结束后恢复默认设置")
    private String end;
}
