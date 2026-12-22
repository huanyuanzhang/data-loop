package com.deepway.adc.system.controller.open.vo.api;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;

@Schema(description = "管理后台 - 开放平台 API Response VO")
@Data
public class ApiRespVO {

    @Schema(description = "主键")
    private Long id;

    @Schema(description = "业务唯一标识")
    private String apiCode;

    @Schema(description = "API 名称")
    private String name;

    @Schema(description = "请求路径")
    private String path;

    @Schema(description = "HTTP 方法")
    private String method;

    @Schema(description = "调用类型：HTTP=直连后端地址，FEIGN=Nacos服务发现")
    private String invokeType;

    @Schema(description = "Nacos 服务名，invoke_type=FEIGN 时使用")
    private String serviceName;

    @Schema(description = "HTTP 后端地址，invoke_type=HTTP 时使用")
    private String serviceUrl;

    @Schema(description = "超时毫秒数")
    private Integer timeoutMs;

    @Schema(description = "发布状态：1=草稿，2=已发布，3=已下架")
    private Integer publishedStatus;

    @Schema(description = "租户校验：1=需要租户，2=无需租户")
    private Integer tenantCheck;

    @Schema(description = "外网是否展示：1=展示在公开目录，2=不展示但网关仍可转发调用")
    private Integer externalVisible;

    @Schema(description = "描述")
    private String description;

    @Schema(description = "入参定义，JSON Schema 文本")
    private String requestSchema;

    @Schema(description = "出参定义，JSON Schema 文本，只描述响应体 data 字段")
    private String responseSchema;

    @Schema(description = "创建人")
    private String creator;

    @Schema(description = "创建时间")
    private LocalDateTime createTime;

    @Schema(description = "更新人")
    private String updater;

    @Schema(description = "更新时间")
    private LocalDateTime updateTime;

}
