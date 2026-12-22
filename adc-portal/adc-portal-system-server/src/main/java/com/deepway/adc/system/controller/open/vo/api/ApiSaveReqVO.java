package com.deepway.adc.system.controller.open.vo.api;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Schema(description = "管理后台 - 开放平台 API 创建/修改 Request VO")
@Data
public class ApiSaveReqVO {

    @Schema(description = "主键，修改时必填")
    private Long id;

    @Schema(description = "API 名称", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotBlank(message = "API名称不能为空")
    @Size(max = 128, message = "API名称长度不能超过128")
    private String name;

    @Schema(description = "请求路径，不含 /open 前缀", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotBlank(message = "请求路径不能为空")
    @Pattern(regexp = "^/.*", message = "请求路径必须以/开头")
    @Size(max = 256, message = "请求路径长度不能超过256")
    private String path;

    @Schema(description = "HTTP 方法", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotBlank(message = "HTTP方法不能为空")
    @Pattern(regexp = "^(GET|POST|PUT|DELETE|PATCH)$", message = "HTTP方法仅支持GET/POST/PUT/DELETE/PATCH")
    private String method;

    @Schema(description = "调用类型：HTTP=直连后端地址，FEIGN=Nacos服务发现", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotBlank(message = "调用类型不能为空")
    private String invokeType;

    @Schema(description = "Nacos 服务名，invoke_type=FEIGN 时必填")
    @Size(max = 128, message = "服务名长度不能超过128")
    private String serviceName;

    @Schema(description = "HTTP 后端地址，仅 host:port，invoke_type=HTTP 时必填")
    @Size(max = 512, message = "后端地址长度不能超过512")
    private String serviceUrl;

    @Schema(description = "超时毫秒数")
    @Min(value = 1, message = "超时必须大于0")
    @Max(value = 300000, message = "超时不能超过300000毫秒")
    private Integer timeoutMs;

    @Schema(description = "租户校验：1=需要租户，2=无需租户；不传默认无需租户")
    private Integer tenantCheck;

    @Schema(description = "外网是否展示：1=展示在公开目录，2=不展示但网关仍可转发调用；不传默认展示")
    private Integer externalVisible;

    @Schema(description = "描述")
    @Size(max = 512, message = "描述长度不能超过512")
    private String description;

    @Schema(description = "入参定义，JSON Schema 文本；保存时可为空，发布前必填")
    private String requestSchema;

    @Schema(description = "出参定义，JSON Schema 文本，只描述响应体 data 字段；保存时可为空，发布前必填")
    private String responseSchema;

}
