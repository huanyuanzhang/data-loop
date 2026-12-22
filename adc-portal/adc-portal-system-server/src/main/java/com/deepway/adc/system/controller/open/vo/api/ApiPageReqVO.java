package com.deepway.adc.system.controller.open.vo.api;

import com.deepway.adc.framework.common.pojo.PageParam;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.ToString;

@Schema(description = "管理后台 - 开放平台 API 分页 Request VO")
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class ApiPageReqVO extends PageParam {

    @Schema(description = "API 名称，模糊匹配")
    private String name;

    @Schema(description = "请求路径，模糊匹配")
    private String path;

    @Schema(description = "HTTP 方法")
    private String method;

    @Schema(description = "调用类型：HTTP/FEIGN")
    private String invokeType;

    @Schema(description = "发布状态：1=草稿，2=已发布，3=已下架")
    private Integer publishedStatus;

}
