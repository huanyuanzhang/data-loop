package com.deepway.adc.data.management.controller.admin.rawdata.vo;

import com.deepway.adc.framework.common.pojo.PageParam;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.ToString;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;

import static com.deepway.adc.framework.common.util.date.DateUtils.FORMAT_YEAR_MONTH_DAY_HOUR_MINUTE_SECOND;

@Schema(description = "管理后台 - 原始数据分页 Request VO")
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class RawDataPageReqVO extends PageParam {

    @Schema(description = "原始数据编号", example = "RAW-E2520_0038-master-20260429104349592")
    private String rawDataNo;

    @Schema(description = "录制名称", example = "E2520_0038_Master_bag_2026_04_29-10_43_49_592")
    private String recordingName;

    @Schema(description = "设备类型：master/slave", example = "master")
    private String device;

    @Schema(description = "关联采集记录ID", example = "1")
    private Long collectRecordId;

    @Schema(description = "采集日期起始", example = "20260401")
    private String collectDateStart;

    @Schema(description = "采集日期结束", example = "20260430")
    private String collectDateEnd;

    @Schema(description = "录制开始时间")
    @DateTimeFormat(pattern = FORMAT_YEAR_MONTH_DAY_HOUR_MINUTE_SECOND)
    private LocalDateTime startTime;

    @Schema(description = "录制结束时间")
    @DateTimeFormat(pattern = FORMAT_YEAR_MONTH_DAY_HOUR_MINUTE_SECOND)
    private LocalDateTime endTime;

    @Schema(description = "数据状态：uploaded/parsed等", example = "uploaded")
    private String status;

    @Schema(description = "上传状态：pending/uploading/success/failed", example = "pending")
    private String uploadStatus;

    @Schema(description = "数据类型：ebag/bag", example = "ebag")
    private String dataType;

    @Schema(description = "车辆id")
    private String vehicleId;

    @Schema(description = "排序字段", example = "createTime")
    private String sortField;

    @Schema(description = "排序方向：asc/desc", example = "desc")
    private String sortOrder;

    // ---- 空字符串转 null，去除前后空格，避免前端传空串导致 IfPresent 条件误命中 ----

    public void setRawDataNo(String rawDataNo) {
        this.rawDataNo = emptyToNull(rawDataNo);
    }

    public void setRecordingName(String recordingName) {
        this.recordingName = emptyToNull(recordingName);
    }

    public void setDevice(String device) {
        this.device = emptyToNull(device);
    }

    public void setCollectDateStart(String collectDateStart) {
        this.collectDateStart = emptyToNull(collectDateStart);
    }

    public void setCollectDateEnd(String collectDateEnd) {
        this.collectDateEnd = emptyToNull(collectDateEnd);
    }

    public void setStatus(String status) {
        this.status = emptyToNull(status);
    }

    public void setUploadStatus(String uploadStatus) {
        this.uploadStatus = emptyToNull(uploadStatus);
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
