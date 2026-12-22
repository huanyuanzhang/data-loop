package com.deepway.adc.datamini.controller.vo.clip;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

@Schema(description = "管理后台 - Clip 标注状态明细 VO（labelStatus 按 taskType 的取值）")
@Data
public class ClipLabelStatusItemRespVO {

    @Schema(description = "标注状态：1=标注中 2=已验收")
    private Integer status;

    @Schema(description = "GT 产物地址，仅已验收且 GT 拷贝完成后有值")
    private String gtPath;

    @Schema(description = "GT 产物生产日期")
    private String deliveryDate;

}
