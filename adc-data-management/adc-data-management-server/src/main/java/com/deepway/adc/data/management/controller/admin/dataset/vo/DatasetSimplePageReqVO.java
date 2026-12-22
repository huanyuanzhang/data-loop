package com.deepway.adc.data.management.controller.admin.dataset.vo;

import com.deepway.adc.framework.common.pojo.PageParam;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.ToString;

@Schema(description = "管理后台 - 数据集分页查询（按用途，含已发布版本）Request VO")
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class DatasetSimplePageReqVO extends PageParam {

    @Schema(description = "用途类型：GENERAL | ANNOTATION | GT | TRAINING | EVALUATION | SIMULATION，不传查全部", example = "SIMULATION")
    private String usageType;

    @Schema(description = "关键字（数据集名称/编号模糊匹配）", example = "仿真")
    private String keyword;

}
