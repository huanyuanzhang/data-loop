package com.deepway.adc.datamini.api.tag.dto.resp;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

/**
 * 管理后台完整标签树响应 VO。
 *
 * <p>版本快照、草稿物化和发布校验使用 Service 层的 {@code TagTreeDTO}，避免接口响应对象进入内部业务链路。</p>
 */
@Schema(description = "管理后台 - 完整标签树 Response VO")
@Data
public class TagTreeRespDTO {

    @Schema(description = "标签树版本编码。")
    private String versionCode;

    @Schema(description = "标签树目录总数。")
    private Integer totalCategories;

    @Schema(description = "标签树标签总数。")
    private Integer totalTags;

    @Schema(description = "标签树根目录列表。")
    private List<TagTreeNodeRespDTO> tree;
}
