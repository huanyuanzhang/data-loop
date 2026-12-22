package com.deepway.adc.data.management.controller.admin.dataset.vo;

import com.deepway.adc.data.management.framework.rpc.tagdist.TagDetailItemResp;
import com.deepway.adc.data.management.framework.rpc.tagdist.TagKeyItemResp;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.ToString;

import java.util.List;

/**
 * 标签 KEY 及其分布明细组装 VO：KEY 统计字段继承外部标签 KEY 接口结构（snake_case），
 * details 为该 KEY 下的分布明细（NUMBER 分桶 / ENUM 枚举值）
 */
@Schema(description = "管理后台 - 数据集标签 KEY 及分布明细 Response VO")
@Data
@ToString(callSuper = true)
@EqualsAndHashCode(callSuper = true)
public class TagKeyDetailRespVO extends TagKeyItemResp {

    @Schema(description = "该标签 KEY 下的分布明细列表")
    private List<TagDetailItemResp> details;

}
