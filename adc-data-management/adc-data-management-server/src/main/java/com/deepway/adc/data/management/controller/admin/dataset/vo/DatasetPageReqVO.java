package com.deepway.adc.data.management.controller.admin.dataset.vo;

import com.deepway.adc.framework.common.pojo.PageParam;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.ToString;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.List;

@Schema(description = "管理后台 - 数据集分页 Request VO")
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class DatasetPageReqVO extends PageParam {

    @Schema(description = "数据集编号（模糊匹配）", example = "DS-CLIP-GENERAL")
    private String datasetNo;

    @Schema(description = "数据集名称（模糊匹配）", example = "cutin_rainy")
    private String name;

    @Schema(description = "关键字（名称 / 数据集编号任一模糊匹配）", example = "cutin")
    private String keyword;

    @Schema(description = "数据集类型：CLIP | SLICE_DATA", example = "CLIP")
    private String datasetType;

    @Schema(description = "使用类型：GENERAL | ANNOTATION | GT | TRAINING | EVALUATION | SIMULATION", example = "GENERAL")
    private String usageType;

    @Schema(description = "来源类型：MINING | MANUAL | COLLECTION | IMPORT | DERIVED", example = "MINING")
    private String sourceType;

    @Schema(description = "标注项目（任务类型，单选，兼容旧版本）", example = "3d_fusion")
    private String taskType;

    @Schema(description = "标注项目（任务类型）列表（多选，精确匹配，优先于 taskType）", example = "[\"3d_fusion\",\"2d_box\"]")
    private List<String> taskTypeList;

    @Schema(description = "状态：ACTIVE | LOCKED | ARCHIVED", example = "ACTIVE")
    private String status;

    @Schema(description = "最新版本预热状态：PENDING | RUNNING | SUCCEEDED | PARTIAL | FAILED | CANCELLED", example = "SUCCEEDED")
    private String preheatStatus;

    @Schema(description = "可见性：PRIVATE | TENANT | PUBLIC", example = "TENANT")
    private String visibility;

    @Schema(description = "创建人 ID（筛选，不传则查可见范围内全部）", example = "1024")
    private String creator;

    @Schema(hidden = true)
    private String currentCreator;

    @Schema(hidden = true)
    private Long tenantId;

    @Schema(description = "排序字段", example = "createTime")
    private String sortField;

    @Schema(description = "排序方向（asc/desc）", example = "desc")
    private String sortOrder;

    public void setDatasetNo(String datasetNo) { this.datasetNo = emptyToNull(datasetNo); }
    public void setName(String name) { this.name = emptyToNull(name); }
    public void setKeyword(String keyword) { this.keyword = emptyToNull(keyword); }
    public void setDatasetType(String datasetType) { this.datasetType = emptyToNull(datasetType); }
    public void setUsageType(String usageType) { this.usageType = emptyToNull(usageType); }
    public void setSourceType(String sourceType) { this.sourceType = emptyToNull(sourceType); }
    public void setTaskType(String taskType) { this.taskType = emptyToNull(taskType); }
    public void setTaskTypeList(List<String> taskTypeList) { this.taskTypeList = normalizeList(taskTypeList); }
    public void setStatus(String status) { this.status = emptyToNull(status); }
    public void setVisibility(String visibility) { this.visibility = emptyToNull(visibility); }
    public void setSortField(String sortField) { this.sortField = emptyToNull(sortField); }
    public void setSortOrder(String sortOrder) { this.sortOrder = emptyToNull(sortOrder); }

    private static String emptyToNull(String value) {
        if (value == null) return null;
        value = value.trim();
        return StringUtils.hasText(value) ? value : null;
    }

    private static List<String> normalizeList(List<String> values) {
        if (values == null || values.isEmpty()) return null;
        List<String> result = new ArrayList<>();
        for (String value : values) {
            String normalized = emptyToNull(value);
            if (normalized != null) {
                result.add(normalized);
            }
        }
        return result.isEmpty() ? null : result;
    }
}

