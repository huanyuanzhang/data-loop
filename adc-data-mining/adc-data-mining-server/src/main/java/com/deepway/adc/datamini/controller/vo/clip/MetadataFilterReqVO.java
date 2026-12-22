package com.deepway.adc.datamini.controller.vo.clip;

import com.deepway.adc.datamini.enums.ArtifactTypeEnum;
import com.deepway.adc.datamini.enums.LifecycleStatusEnum;
import com.deepway.adc.datamini.enums.QualityStatusEnum;
import com.deepway.adc.datamini.enums.ClipSourceTypeEnum;
import com.deepway.adc.datamini.enums.StandardizationStatusEnum;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.io.Serializable;
import java.util.List;

/**
 * Metadata 条件平铺，所有字段可选
 */
@Data
@Schema(description = "Metadata 过滤条件")
public class MetadataFilterReqVO implements Serializable {

    @Schema(description = "Clip 编号（模糊匹配）", example = "clip_E2520_0038")
    private String clipNo;

    @Schema(description = "Clip 编号列表（批量精确 IN 匹配；服务端 trim/去空/去重；上限 1000；与 clipNo 同时传入取交集）")
    @Size(max = 1000, message = "clipNos 批量上限 1000")
    private List<String> clipNos;

    @Schema(description = "车辆 ID 列表（模糊匹配）")
    private List<String> vehicleIds;

    @Schema(description = "pincode 列表")
    private List<String> pingcodes;

    @Schema(description = "业务来源类型列表")
    private List<ClipSourceTypeEnum> sourceTypes;

    @Schema(description = "质量状态")
    private QualityStatusEnum qualityStatus;

    @Schema(description = "标准化状态")
    private StandardizationStatusEnum standardizationStatus;

    @Schema(description = "产物类型列表")
    @Deprecated
    private List<ArtifactTypeEnum> artifactTypes;

    @Schema(description = "生命周期状态")
    private LifecycleStatusEnum lifecycleStatus;

    @Schema(description = "是否已标注")
    @Deprecated
    private Boolean labelingStatus;

    @Schema(description = "标注任务类型（label_status）：null/空串=不过滤；no_label=未送标（label_status 为空对象）；"
            + "其他值为标注项目名，查该项目已送标（label_status 含该 key），如 traffic_light",
            example = "traffic_light")
    private String taskType;

    @Schema(description = "标注项目（标注任务类型）列表（多选，OR 关系，优先于 taskType）：传 no_label 查未送标（label_status 为空），传具体任务类型（如 3d_fusion）查该类型已送标",
            example = "[\"no_label\",\"3d_fusion\"]")
    private List<String> taskTypeList;

    @Schema(description = "是否已入数据集")
    private Boolean datasetStatus;

    @Schema(description = "业务来源 ID 列表")
    private List<String> sourceRefIds;

    @Schema(description = "数据来源类型")
    private String cutSourceType;

    @Schema(description = "数据来源 ID 列表")
    private List<String> cutSourceIds;
}
