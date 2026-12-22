package com.deepway.adc.data.management.controller.admin.slice.vo;

import com.deepway.adc.framework.common.pojo.PageParam;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.ToString;
import org.springframework.util.StringUtils;

import java.util.Arrays;
import java.util.List;

@Schema(description = "管理后台 - 切片数据分页 Request VO")
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class SliceDataPageReqVO extends PageParam {

    @Schema(description = "切片编号", example = "SL-E2520_0038-BAG-20260429104545592-001")
    private String sliceDataNo;

    @Schema(description = "原始数据主键 ID", example = "1024")
    private Long rawDataId;

    @Schema(description = "文件名", example = "pnc_E2520_0038_bag_2026_04_29")
    private String fileName;

    @Schema(description = "文件类型（zip, directory）", example = "zip")
    private String fileType;

    @Schema(description = "数据类型（bag, ebag, log, can）", example = "bag")
    private String dataType;

    @Schema(description = "车辆 ID", example = "E2520_0038")
    private String vehicleId;

    @Schema(description = "模块名称", example = "perception")
    private String moduleName;

    @Schema(description = "topic 名称（逗号/空格分隔可传多个，取交集，精确匹配，兼容 bag/ebag 两种 metadata 结构）",
            example = "/Frequency/Master0,/map_mark_info")
    private String topic;

    @Schema(description = "采集日期起始（YYYYMMDD）", example = "20260101")
    private String collectDateStart;

    @Schema(description = "采集日期结束（YYYYMMDD）", example = "20260601")
    private String collectDateEnd;

    @Schema(description = "质检状态（pending, pass, fail, warning）", example = "pending")
    private String qcStatus;

    @Schema(description = "数据状态（new, created, clip_triggered, clip_completed, clip_failed）", example = "created")
    private String status;

    @Schema(description = "PingCode 编号", example = "DEBUGBUG-L4-DEV-354")
    private String pingCodeId;

    @Schema(description = "PingCode 编号（模糊匹配）", example = "DEBUGBUG")
    private String pingCodeNo;

    private List<String> pingCodeNoList;

    @Schema(description = "PingCode 标题", example = "感知模块 bag 数据时间戳异常")
    private String pingCodeTitle;

    @Schema(description = "排序字段", example = "createTime")
    private String sortField;

    @Schema(description = "排序方向（asc/desc）", example = "desc")
    private String sortOrder;

    /**
     * 覆盖父类 pageSize 校验：允许 -1（BaseMapperX 的 PAGE_SIZE_NONE，不分页查全量）。
     * 父类 @Min(1) 作用于父类字段（反序列化后恒为 null，不参与校验），
     * 实际值存入本字段并按此处约束校验。
     */
    @Schema(description = "每页条数，-1 表示不分页查全量")
    @Min(value = -1, message = "每页条数最小值为 -1")
    @Max(value = 200, message = "每页条数最大值为 200")
    private Integer pageSize;

    @Override
    public Integer getPageSize() {
        return pageSize;
    }

    @Override
    public PageParam setPageSize(Integer pageSize) {
        this.pageSize = pageSize;
        return this;
    }

    // ---- 空字符串转 null，避免前端传空串导致 IfPresent 条件误命中 ----

    public void setSliceDataNo(String sliceDataNo) {
        this.sliceDataNo = emptyToNull(sliceDataNo);
    }

    public void setFileName(String fileName) {
        this.fileName = emptyToNull(fileName);
    }

    public void setFileType(String fileType) {
        this.fileType = emptyToNull(fileType);
    }

    public void setDataType(String dataType) {
        this.dataType = emptyToNull(dataType);
    }

    public void setVehicleId(String vehicleId) {
        this.vehicleId = emptyToNull(vehicleId);
    }

    public void setModuleName(String moduleName) {
        this.moduleName = emptyToNull(moduleName);
    }

    public void setTopic(String topic) {
        this.topic = emptyToNull(topic);
    }

    /** topic 拆分：逗号（中英文）/空白分隔，去空去重，最多 10 个（metadata 中取交集查询） */
    @Schema(hidden = true)
    public List<String> getTopicList() {
        if (topic == null || topic.isBlank()) {
            return List.of();
        }
        return Arrays.stream(topic.split("[,，\\s]+"))
                .map(String::trim)
                .filter(StringUtils::hasText)
                .distinct()
                .limit(10)
                .toList();
    }

    public void setCollectDateStart(String collectDateStart) {
        this.collectDateStart = emptyToNull(collectDateStart);
    }

    public void setCollectDateEnd(String collectDateEnd) {
        this.collectDateEnd = emptyToNull(collectDateEnd);
    }

    public void setQcStatus(String qcStatus) {
        this.qcStatus = emptyToNull(qcStatus);
    }

    public void setStatus(String status) {
        this.status = emptyToNull(status);
    }

    public void setPingCodeId(String pingCodeId) {
        this.pingCodeId = emptyToNull(pingCodeId);
    }

    public void setPingCodeNo(String pingCodeNo) {
        this.pingCodeNo = emptyToNull(pingCodeNo);
    }

    public void setPingCodeTitle(String pingCodeTitle) {
        this.pingCodeTitle = emptyToNull(pingCodeTitle);
    }

    public void setSortField(String sortField) {
        this.sortField = emptyToNull(sortField);
    }

    public void setSortOrder(String sortOrder) {
        this.sortOrder = emptyToNull(sortOrder);
    }

    private static String emptyToNull(String value) {
        if (value == null) {
            return null;
        }
        value = value.trim();
        return StringUtils.hasText(value) ? value : null;
    }
}