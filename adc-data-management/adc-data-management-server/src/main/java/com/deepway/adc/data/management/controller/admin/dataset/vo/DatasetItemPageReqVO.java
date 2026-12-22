package com.deepway.adc.data.management.controller.admin.dataset.vo;

import com.deepway.adc.framework.common.pojo.PageParam;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.ToString;
import org.springframework.util.StringUtils;

@Schema(description = "管理后台 - 数据集条目分页 Request VO")
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class DatasetItemPageReqVO extends PageParam {

    @Schema(description = "数据集 ID", example = "1")
    private Long datasetId;

    @Schema(description = "版本 ID", requiredMode = Schema.RequiredMode.REQUIRED, example = "1")
    private Long versionId;

    @Schema(description = "条目类型：CLIP | SLICE_DATA", example = "CLIP")
    private String itemType;

    @Schema(description = "条目状态：AVAILABLE | EXPIRED", example = "AVAILABLE")
    private String status;

    @Schema(description = "条目编号（模糊匹配）", example = "clip_E2520")
    private String itemNo;

    @Schema(description = "排序字段", example = "createTime")
    private String sortField;

    @Schema(description = "排序方向（asc/desc）", example = "desc")
    private String sortOrder;

    public void setItemType(String itemType) { this.itemType = emptyToNull(itemType); }
    public void setStatus(String status) { this.status = emptyToNull(status); }
    public void setItemNo(String itemNo) { this.itemNo = emptyToNull(itemNo); }
    public void setSortField(String sortField) { this.sortField = emptyToNull(sortField); }
    public void setSortOrder(String sortOrder) { this.sortOrder = emptyToNull(sortOrder); }

    private static String emptyToNull(String value) {
        if (value == null) return null;
        value = value.trim();
        return StringUtils.hasText(value) ? value : null;
    }
}
