package com.deepway.adc.data.management.controller.admin.slice.vo;

import com.deepway.adc.data.management.controller.admin.viz.vo.VizDataRespVO;
import com.fasterxml.jackson.annotation.JsonRawValue;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

@Schema(description = "管理后台 - 切片数据 Response VO")
@Data
public class SliceDataRespVO {

    @Schema(description = "主键", requiredMode = Schema.RequiredMode.REQUIRED, example = "1")
    private Long id;

    @Schema(description = "业务主键，切片编号", requiredMode = Schema.RequiredMode.REQUIRED, example = "SL-E2520_0038-BAG-20260429104545592-001")
    private String sliceDataNo;

    @Schema(description = "原始数据主键 ID", example = "1024")
    private Long rawDataId;

    @Schema(description = "冗余关联采集任务 ID", example = "2048")
    private Long collectTaskId;

    @Schema(description = "关联采集记录 ID", example = "4096")
    private Long collectRecordId;

    @Schema(description = "文件名", requiredMode = Schema.RequiredMode.REQUIRED, example = "pnc_E2520_0038_bag_2026_04_29-10_43_49_592_20260429104649_20260429104849.zip")
    private String fileName;

    @Schema(description = "文件类型（zip, directory）", requiredMode = Schema.RequiredMode.REQUIRED, example = "zip")
    private String fileType;

    @Schema(description = "数据类型（bag, ebag, log, can）", requiredMode = Schema.RequiredMode.REQUIRED, example = "bag")
    private String dataType;

    @Schema(description = "文件大小（字节）", example = "10000")
    private Long size;

    @Schema(description = "文件存储路径（BOS 路径）", requiredMode = Schema.RequiredMode.REQUIRED, example = "bos:/adc-data-raw-test/slice/pnc_E2520_0038_bag_2026_04_29.zip")
    private String filePath;

    @Schema(description = "车辆 ID", requiredMode = Schema.RequiredMode.REQUIRED, example = "E2520_0038")
    private String vehicleId;

    @Schema(description = "采集日期（YYYYMMDD）", requiredMode = Schema.RequiredMode.REQUIRED, example = "20260429")
    private String collectDate;

    @Schema(description = "模块名称（alg, pnc, em, nn，仅 data_type=bag 时有效）", example = "pnc")
    private String moduleName;

    @Schema(description = "切片执行 Agent 标识", example = "agent-hangzhou-e880887414a6")
    private String agentName;

    @Schema(description = "切片数据起始时间", requiredMode = Schema.RequiredMode.REQUIRED)
    private LocalDateTime startTime;

    @Schema(description = "切片数据结束时间", requiredMode = Schema.RequiredMode.REQUIRED)
    private LocalDateTime endTime;

    @Schema(description = "切片时长（秒）", requiredMode = Schema.RequiredMode.REQUIRED, example = "120")
    private Integer durationSec;

    @Schema(description = "切片作业 ID", requiredMode = Schema.RequiredMode.REQUIRED, example = "12345")
    private String sliceJobId;

    @Schema(description = "切片作业整体耗时（秒）", requiredMode = Schema.RequiredMode.REQUIRED, example = "300")
    private Integer sliceTotalTime;

    @Schema(description = "解压后大小（字节）", example = "2097152")
    private Long unzipSize;

    @Schema(description = "解压后路径（BOS 路径）", example = "bos:/adc-data-raw-test/slice/pnc_E2520_0038_bag_2026_04_29/unzip/")
    private String unzipPath;

    @Schema(description = "状态（created, qc_pending, qc_pass, qc_fail, processing, active, archived, deleted）",
            requiredMode = Schema.RequiredMode.REQUIRED, example = "created")
    private String status;

    @Schema(description = "状态字典文本", example = "已创建")
    private String statusDict;

    @Schema(description = "质检状态（pending, pass, fail, warning）", example = "pending")
    private String qcStatus;

    @Schema(description = "质检状态字典文本", example = "待质检")
    private String qcStatusDict;

    @Schema(description = "质检报告地址", example = "bos:/adc-data-qc/report/E2520_0038_20260429.html")
    private String qcReportPath;

    @Schema(description = "PingCode ID", example = "6a1d224a83e3f82000f4aa05")
    private String pingCodeId;

    @Schema(description = "PingCode 编号", example = "DEBUGBUG-L4-DEV-354")
    private String pingCodeNo;

    @Schema(description = "PingCode 标题", example = "感知模块 bag 数据时间戳异常")
    private String pingCodeTitle;

    @Schema(description = "问题发生时间戳（毫秒）", example = "1781433066000")
    private Long pingCodeIssueTime;

    @Schema(description = "PingCode 缺陷链接", example = "https://pingcode.deepway.com/pjm/items/6a32137fb537d42e22ce8ca0?#L4-19162")
    private String pingCodeUrl;

    @Schema(description = "BOS 文件下载地址列表", example = "[\"https://bj.bcebos.com/adc-data-raw-test/slice/file1.zip\"]")
    private List<String> downloadUrlList;

    @Schema(description = "元数据 JSON")
    @JsonRawValue
    private String metadataJson;

    @Schema(description = "切片作业 JSON")
    @JsonRawValue
    private String sliceJobJson;

    @Schema(description = "流水线失败原因（成功时为空）", example = "流水线执行超时")
    private String errorMessage;

    @Schema(description = "创建时间", requiredMode = Schema.RequiredMode.REQUIRED)
    private LocalDateTime createTime;

    @Schema(description = "可视化数据列表")
    private List<VizDataRespVO> vizDataList;

}
