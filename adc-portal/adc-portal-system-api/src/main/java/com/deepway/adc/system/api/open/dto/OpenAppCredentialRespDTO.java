package com.deepway.adc.system.api.open.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

/**
 * 开放平台应用凭证 Response DTO。
 *
 * <p>类名用 Credential 而非 Resp，显式标记本 DTO 承载明文密钥、仅限 adc-open 验签链路使用，
 * 不得被误用于列表展示。</p>
 */
@Schema(name = "RPC 服务 - 开放平台应用凭证 Response DTO")
@Data
public class OpenAppCredentialRespDTO {

    @Schema(description = "应用编号", requiredMode = Schema.RequiredMode.REQUIRED, example = "1024")
    private Long id;

    @Schema(description = "应用业务标识，用于注入转发头 app-code", requiredMode = Schema.RequiredMode.REQUIRED, example = "deepway-tsp")
    private String appCode;

    @Schema(description = "应用签名标识", requiredMode = Schema.RequiredMode.REQUIRED, example = "ak_7f3d9c2e8b1a4056")
    private String appKey;

    @Schema(description = "HMAC 密钥明文，验签必须在 adc-open 侧完成", requiredMode = Schema.RequiredMode.REQUIRED, example = "sk_9e2b7c4d1f8a3056")
    private String appSecret;

    @Schema(description = "启用状态，参见 EnabledStatusEnum 枚举：1=启用，2=禁用", requiredMode = Schema.RequiredMode.REQUIRED, example = "1")
    private Integer enabledStatus;

}
