package com.deepway.adc.datamini.controller.vo.tag;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

/**
 * 标签修改记录响应 VO。
 *
 * <p>起止时间以纳秒字符串返回（与提交口径一致，防 JS 精度丢失）；
 * createTime 为已格式化的展示文案（yyyy-MM-dd HH:mm:ss），前端直接展示。</p>
 */
@Schema(description = "管理后台 - 标签修改记录 Response VO")
@Data
public class TagModifyRecordRespVO {

    @Schema(description = "记录ID", example = "1024")
    private Long id;

    @Schema(description = "Clip 编号", example = "clip_E2521_1927")
    private String clipNo;

    @Schema(description = "标签编码", example = "road_type")
    private String tagCode;

    @Schema(description = "标签名称", example = "道路类型")
    private String tagName;

    @Schema(description = "修改后的新值", example = "highway")
    private String tagValue;

    @Schema(description = "修改/删除前的旧值；CREATE 为 null", example = "urban_road")
    private String tagValueOld;

    @Schema(description = "值类型：ENUM / NUMBER / BOOL", example = "ENUM")
    private String valueType;

    @Schema(description = "区间起始时间（纳秒字符串）", example = "1731402588000000000")
    private String startTime;

    @Schema(description = "区间结束时间（纳秒字符串）", example = "1731402598000000000")
    private String endTime;

    @Schema(description = "帧级目标标识，可空")
    private String targetId;

    @Schema(description = "操作类型：1新增，2修改，3删除", example = "1")
    private Integer operationType;

    @Schema(description = "记录状态：1待确认，2已生效，3已撤销", example = "1")
    private Integer recordStatus;

    @Schema(description = "操作人名称", example = "张三")
    private String operatorName;

    @Schema(description = "更新人姓名（最近一次变更该记录的操作人：覆盖废弃/确认/撤销）", example = "李四")
    private String updaterName;

    @Schema(description = "修改原因", example = "模型漏检补打")
    private String remark;

    @Schema(description = "创建时间（yyyy-MM-dd HH:mm:ss）", example = "2026-11-13 15:30:00")
    private String createTime;
}
