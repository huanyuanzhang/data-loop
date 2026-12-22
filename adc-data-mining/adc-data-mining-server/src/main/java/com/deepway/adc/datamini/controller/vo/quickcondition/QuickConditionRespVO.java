package com.deepway.adc.datamini.controller.vo.quickcondition;

import com.fasterxml.jackson.databind.JsonNode;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.io.Serializable;
import java.time.LocalDateTime;

@Schema(description = "快捷查询条件响应")
@Data
public class QuickConditionRespVO implements Serializable {

    @Schema(description = "自增主键", example = "12")
    private Long id;

    @Schema(description = "查询名称", example = "夜间场景")
    private String name;

    @Schema(description = "条件快照（collectTime/metadataFilter/tagFilter，嵌套 JSON 对象原样回显）")
    private JsonNode conditionSnapshot;

    @Schema(description = "可见范围：USER 仅自己可见 / SHARED 所有人可见", example = "SHARED")
    private String visibility;

    @Schema(description = "创建人用户 ID", example = "1024")
    private Long userId;

    @Schema(description = "最近更新操作人用户 ID", example = "1024")
    private Long updaterUserId;

    @Schema(description = "创建时间")
    private LocalDateTime createTime;

    @Schema(description = "更新时间")
    private LocalDateTime updateTime;
}