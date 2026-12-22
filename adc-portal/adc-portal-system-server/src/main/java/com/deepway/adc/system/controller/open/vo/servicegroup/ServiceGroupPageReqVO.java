package com.deepway.adc.system.controller.open.vo.servicegroup;

import com.deepway.adc.framework.common.pojo.PageParam;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.ToString;

@Schema(description = "管理后台 - 开放平台服务组分页 Request VO")
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class ServiceGroupPageReqVO extends PageParam {

    @Schema(description = "服务组名称，模糊匹配")
    private String name;

}
