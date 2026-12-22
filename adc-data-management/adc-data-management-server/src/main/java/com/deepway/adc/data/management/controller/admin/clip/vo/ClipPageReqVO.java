package com.deepway.adc.data.management.controller.admin.clip.vo;

import com.deepway.adc.framework.common.pojo.PageParam;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.ToString;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

import static com.deepway.adc.framework.common.util.date.DateUtils.FORMAT_YEAR_MONTH_DAY_HOUR_MINUTE_SECOND;

@Schema(description = "管理后台 - Clip 分页 Request VO")
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class ClipPageReqVO extends PageParam {

    @Schema(description = "数据集版本 ID：传入则只返回该版本下的条目 clip（join dm_dataset_item）", example = "4")
    private Long versionId;

    @Schema(description = "Clip 编号（模糊匹配）", example = "clip_E2520_0038")
    private String clipNo;

    @Schema(description = "车辆 ID（模糊匹配）", example = "E2520_0038")
    private String vehicleId;

    @Schema(description = "业务来源：COLLECTION/TRIGGER/PINGCODE/MANUAL/MINING", example = "PINGCODE")
    private String sourceType;

    @Schema(description = "业务来源 ID 列表（多选，精确匹配）", example = "[\"L4-1334\",\"L4-1335\"]")
    private List<String> sourceRefIds;

    @Schema(description = "数据来源类型：RAW_DATA/SLICE_DATA", example = "RAW_DATA")
    private String cutSourceType;

    @Schema(description = "数据来源 ID 列表（多选，精确匹配）",
            example = "[\"raw_20260101_E2520_001\",\"slice_xxx\"]")
    private List<String> cutSourceIds;

    @Schema(description = "处理状态：SEGMENTED/STANDARDIZING/STANDARDIZED/STANDARDIZE_FAILED/FAILED", example = "STANDARDIZED")
    private String processStatus;

    @Schema(description = "质量状态：UNKNOWN/PASS/WARNING/FAIL", example = "PASS")
    private String qualityStatus;

    @Schema(description = "生命周期：ACTIVE/ARCHIVED/DEPRECATED", example = "ACTIVE")
    private String lifecycleStatus;

    @Schema(description = "采集开始时间起", example = "2026-01-01 00:00:00")
    @DateTimeFormat(pattern = FORMAT_YEAR_MONTH_DAY_HOUR_MINUTE_SECOND)
    private LocalDateTime startTimeBegin;

    @Schema(description = "采集开始时间止", example = "2026-08-01 23:59:59")
    @DateTimeFormat(pattern = FORMAT_YEAR_MONTH_DAY_HOUR_MINUTE_SECOND)
    private LocalDateTime startTimeEnd;

    @Schema(description = "时长（秒，精确匹配）", example = "30")
    private Integer durationSec;

    @Schema(description = "标注项目（标注任务类型，单选，兼容旧版本）：传 no_label 查未送标（label_status 为空），传具体任务类型（如 3d_fusion）查该类型已送标",
            example = "no_label")
    private String taskType;

    @Schema(description = "标注项目（标注任务类型）列表（多选，OR 关系，优先于 taskType）：传 no_label 查未送标（label_status 为空），传具体任务类型（如 3d_fusion）查该类型已送标",
            example = "[\"no_label\",\"3d_fusion\"]")
    private List<String> taskTypeList;

    @Schema(description = "排序字段", example = "startTime")
    private String sortField;

    @Schema(description = "排序方向（asc/desc）", example = "desc")
    private String sortOrder;

    public void setClipNo(String clipNo) {
        this.clipNo = emptyToNull(clipNo);
    }

    public void setVehicleId(String vehicleId) {
        this.vehicleId = emptyToNull(vehicleId);
    }

    public void setSourceType(String sourceType) {
        this.sourceType = emptyToNull(sourceType);
    }

    public void setCutSourceType(String cutSourceType) {
        this.cutSourceType = emptyToNull(cutSourceType);
    }

    public void setProcessStatus(String processStatus) {
        this.processStatus = emptyToNull(processStatus);
    }

    public void setQualityStatus(String qualityStatus) {
        this.qualityStatus = emptyToNull(qualityStatus);
    }

    public void setLifecycleStatus(String lifecycleStatus) {
        this.lifecycleStatus = emptyToNull(lifecycleStatus);
    }

    public void setTaskType(String taskType) {
        this.taskType = emptyToNull(taskType);
    }

    public void setTaskTypeList(List<String> taskTypeList) {
        this.taskTypeList = normalizeList(taskTypeList);
    }

    public void setSortField(String sortField) {
        this.sortField = emptyToNull(sortField);
    }

    public void setSortOrder(String sortOrder) {
        this.sortOrder = emptyToNull(sortOrder);
    }

    public void setSourceRefIds(List<String> sourceRefIds) {
        this.sourceRefIds = normalizeList(sourceRefIds);
    }

    public void setCutSourceIds(List<String> cutSourceIds) {
        this.cutSourceIds = normalizeList(cutSourceIds);
    }

    private static List<String> normalizeList(List<String> values) {
        if (values == null || values.isEmpty()) {
            return null;
        }
        List<String> result = new ArrayList<>();
        for (String value : values) {
            String normalized = emptyToNull(value);
            if (normalized != null) {
                result.add(normalized);
            }
        }
        return result.isEmpty() ? null : result;
    }

    private static String emptyToNull(String value) {
        if (value == null) {
            return null;
        }
        value = value.trim();
        return StringUtils.hasText(value) ? value : null;
    }
}
