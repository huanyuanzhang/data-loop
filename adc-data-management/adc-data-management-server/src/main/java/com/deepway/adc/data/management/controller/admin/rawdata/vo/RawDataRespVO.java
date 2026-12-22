package com.deepway.adc.data.management.controller.admin.rawdata.vo;

import com.fasterxml.jackson.annotation.JsonRawValue;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

@Schema(description = "管理后台 - 原始数据 Response VO")
@Data
public class RawDataRespVO {

    @Schema(description = "主键ID", example = "1")
    private Long id;

    @Schema(description = "原始数据编号", example = "RAW-E2520_0038-master-20260429104349592")
    private String rawDataNo;

    @Schema(description = "录制名称", example = "E2520_0038_Master_bag_2026_04_29-10_43_49_592")
    private String recordingName;

    @Schema(description = "设备类型：master/slave", example = "master")
    private String device;

    @Schema(description = "关联采集记录ID", example = "1")
    private Long collectRecordId;

    @Schema(description = "采集日期，格式yyyyMMdd", example = "20260429")
    private String collectDate;

    @Schema(description = "录制开始时间")
    private LocalDateTime startTime;

    @Schema(description = "录制结束时间")
    private LocalDateTime endTime;

    @Schema(description = "录制时长，单位秒", example = "3600")
    private Integer durationSec;

    @Schema(description = "bag文件数量", example = "3")
    private Integer fileCount;

    @Schema(description = "总文件大小，单位字节", example = "1073741824")
    private Long totalSize;

    @Schema(description = "数据存储目录路径", example = "bos://bucket/rawdata/xxx")
    private String storagePath;

    @Schema(description = "元数据yaml文件路径", example = "bos://bucket/rawdata/xxx/metadata.yaml")
    private String metadataPath;

    @Schema(description = "上传状态：pending/uploading/success/failed", example = "success")
    private String uploadStatus;

    @Schema(description = "上传开始时间")
    private LocalDateTime uploadStartTime;

    @Schema(description = "上传结束时间")
    private LocalDateTime uploadEndTime;

    @Schema(description = "完整元数据JSON内容")
    @JsonRawValue
    private String metadataJson;

    @Schema(description = "录制开始时间戳，纳秒级", example = "1714358629592000000")
    private Long startTimestampNs;

    @Schema(description = "录制结束时间戳，纳秒级", example = "1714362229592000000")
    private Long endTimestampNs;

    @Schema(description = "数据状态：uploaded/parsed等", example = "uploaded")
    private String status;

    @Schema(description = "数据来源：collect/test", example = "collect")
    private String dataSource;

    @Schema(description = "数据状态字典文本")
    private String statusDict;

    @Schema(description = "上传状态字典文本")
    private String uploadStatusDict;

    @Schema(description = "数据类型：ebag/bag", example = "ebag")
    private String dataType;

    @Schema(description = "车辆id")
    private String vehicleId;

    @Schema(description = "租户ID", example = "1")
    private Long tenantId;

    @Schema(description = "流水线失败原因（成功时为空）", example = "流水线执行超时")
    private String errorMessage;

    @Schema(description = "创建时间")
    private LocalDateTime createTime;

    @Schema(description = "更新时间")
    private LocalDateTime updateTime;

    @Schema(description = "BOS文件预签名下载地址列表")
    private List<String> downloadUrlList;

}
