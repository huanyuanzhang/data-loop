package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

/**
 * Tagger 标签清单单项（保存接口的 items 元素，也是一站式创建接口的 tags 元素）
 * <p>
 * 值类型不在本对象里：tag_value_type 由服务端按发布标签树的标签定义推导，前端只提交标签与取值，
 * 避免前端传错类型与定义不一致。
 */
@Data
@Schema(description = "Tagger 标签清单单项")
public class TaggerTagItemReqVO {

    @Schema(description = "标签编码，必填，且必须存在于当前发布标签树", example = "tag_road_facility")
    private String tagCode;

    @Schema(description = "标签值：ENUM 类必填且必须落在标签枚举取值域内；NUMBER / STRING 类必须为空（不枚举值，口径写 remark）", example = "标识牌")
    private String tagValue;

    @Schema(description = "说明：值口径、单位或算法窗口，最长 512 字符")
    private String remark;
}
