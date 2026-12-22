package com.deepway.adc.datamini.controller.vo.tag;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

/**
 * 标签树直接下级目录响应 VO。
 */
@Schema(description = "管理后台 - 标签树直接下级目录 Response VO")
@Data
public class TagTreeNodeListRespVO {

    @Schema(description = "本次查询所使用的标签树版本编码。")
    private String tagTreeVersionCode;

    @Schema(description = "本次查询所使用的标签树版本状态：0草稿，1待审核，2已发布，" + "3已驳回，4已废弃。")
    private Integer tagTreeVersionStatus;

    @Schema(description = "当前版本是否允许修改。")
    private Boolean editable;

    @Schema(description = "当前目录分页或全树搜索命中的目录总数。")
    private Long total;

    @Schema(description = "当前页目录摘要列表。")
    private List<TagTreeCategoryRespVO> categories;
}
