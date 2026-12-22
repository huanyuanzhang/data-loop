package com.deepway.adc.datamini.controller.vo.quickcondition;

import com.deepway.adc.datamini.controller.vo.mining.MiningTaskConditionSnapshotReqVO;
import com.deepway.adc.datamini.enums.QuickConditionVisibilityEnum;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.io.Serializable;

@Schema(description = "快捷查询条件保存请求")
@Data
public class QuickConditionSaveReqVO implements Serializable {

    @Schema(description = "查询名称", example = "夜间场景")
    @NotBlank(message = "查询名称不能为空")
    @Size(max = 128, message = "查询名称最长 128 字符")
    private String name;

    /** 刻意复用挖掘任务快照结构，保证与正式查询条件（collectTime/metadataFilter/tagFilter）同构 */
    @Schema(description = "条件快照（collectTime/metadataFilter/tagFilter，与正式查询条件同构）")
    @NotNull(message = "条件快照不能为空")
    @Valid
    private MiningTaskConditionSnapshotReqVO conditionSnapshot;

    @Schema(description = "可见范围：USER 仅自己可见 / SHARED 所有人可见", example = "SHARED")
    @NotNull(message = "可见范围不能为空")
    private QuickConditionVisibilityEnum visibility;
}