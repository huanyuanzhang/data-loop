package com.deepway.adc.system.controller.open.vo.app;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;

@Schema(description = "管理后台 - 开放平台应用 Response VO")
@Data
public class AppRespVO {

    @Schema(description = "主键")
    private Long id;

    @Schema(description = "业务唯一标识")
    private String appCode;

    @Schema(description = "应用名称")
    private String appName;

    @Schema(description = "应用凭证标识")
    private String appKey;

    @Schema(description = "密钥，仅展示后4位，完整值仅在创建/重置时返回一次")
    private String appSecret;

    @Schema(description = "启用状态：1=启用，2=禁用")
    private Integer enabledStatus;

    @Schema(description = "描述")
    private String description;

    @Schema(description = "创建人")
    private String creator;

    @Schema(description = "创建时间")
    private LocalDateTime createTime;

    @Schema(description = "更新人")
    private String updater;

    @Schema(description = "更新时间")
    private LocalDateTime updateTime;

}
