package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * Tagger 标签关联响应（一行 = tagger 产出的一个标签值）
 */
@Data
@Schema(description = "Tagger 标签关联响应")
public class TaggerTagRespVO {

    @Schema(description = "关联 ID", example = "1")
    private Long id;

    @Schema(description = "归属 tagger 编码", example = "LaneTagger")
    private String taggerCode;

    @Schema(description = "标签编码", example = "tag_road_facility")
    private String tagCode;

    @Schema(description = "标签值；NUMBER / STRING 类为空串（计算口径看 remark）", example = "标识牌")
    private String tagValue;

    @Schema(description = "值类型：ENUM / NUMBER / STRING", example = "ENUM")
    private String tagValueType;

    @Schema(description = "说明：值口径、单位或算法窗口")
    private String remark;

    @Schema(description = "绑定时间")
    private LocalDateTime createTime;

    @Schema(description = "更新时间")
    private LocalDateTime updateTime;
}
