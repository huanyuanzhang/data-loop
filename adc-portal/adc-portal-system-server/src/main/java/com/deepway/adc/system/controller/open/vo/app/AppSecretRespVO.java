package com.deepway.adc.system.controller.open.vo.app;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

@Schema(description = "管理后台 - 开放平台应用密钥 Response VO，仅创建/重置密钥时返回一次完整值")
@Data
public class AppSecretRespVO {

    @Schema(description = "业务唯一标识")
    private String appCode;

    @Schema(description = "应用凭证标识")
    private String appKey;

    @Schema(description = "完整密钥，请妥善保存，此后仅展示后4位")
    private String appSecret;

}
