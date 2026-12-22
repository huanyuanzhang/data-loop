package com.deepway.adc.datamini.controller.vo.clip;

import com.deepway.adc.datamini.enums.*;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;
import java.util.List;
import java.util.Map;

/**
 * Clip 标准化出参 — 不可变
 */
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Data
@Schema(description = "Clip 详情信息")
public class ClipRespVO implements Serializable {

    @Schema(description = "Clip 唯一标识", example = "C20250115001")
    String clipId;

    @Schema(description = "Clip 编号", example = "E2520_0038")
    String clipNo;

    @Schema(description = "业务来源 ID")
    String sourceRefId;

    @Schema(description = "采集类型")
    String cutSourceType;

    @Schema(description = "采集 ID")
    String cutSourceId;

    @Schema(description = "运行 ID")
    Long runId;

    @Schema(description = "车辆 ID", example = "V001")
    String vehicleId;

    @Schema(description = "开始时间（时间戳）")
    Long startTime;

    @Schema(description = "结束时间（时间戳）")
    Long endTime;

    @Schema(description = "时长（秒）")
    Integer durationSec;

    @Schema(description = "业务来源类型")
    ClipSourceTypeEnum sourceType;

    @Schema(description = "标签列表")
    List<String> tags;

    @Schema(description = "标签详情列表")
    List<TagInfoVO> tagDetails;

    @Schema(description = "产物类型列表")
    List<ArtifactTypeEnum> artifacts;

    @Schema(description = "产物数量")
    Integer artifactCount;

    @Schema(description = "质量状态")
    QualityStatusEnum qualityStatus;

    @Schema(description = "处理状态")
    ProcessStatusEnum processStatus;

    @Schema(description = "是否已标注")
    Boolean labelingStatus;

    @Schema(description = "标注状态明细：{taskType: 明细}，明细含 status（1=标注中 2=已验收）与 gtPath（GT 产物地址，未拷贝完成时为 null）")
    private Map<String, ClipLabelStatusItemRespVO> labelStatus;

    @Schema(description = "是否已入数据集")
    Boolean datasetStatus;

    @Schema(description = "clip 预热状态（NONE/PENDING/RUNNING/READY/FAILED，dataset 查询时返回）")
    private String preheatStatus;

    @Schema(description = "GT 预热状态明细：{labelType: {status, error}}，dataset 查询时返回")
    private Map<String, GtPreheatStatusItemRespVO> gtPreheatStatus;

    @Schema(description = "clip路径")
    private String clipPath;

    @Schema(description = "回放 URL")
    String playbackUrl;

    @Schema(description = "生命周期状态")
    LifecycleStatusEnum lifecycleStatus;

    @Schema(description = "创建时间（时间戳）")
    Long createTime;

    @Schema(description = "PingCode 跳转链接（业务来源为 PINGCODE 时返回）")
    private String pingCodeUrl;

    @Schema(description = "PingCode 工作项 ID（业务来源为 PINGCODE 时返回）")
    private String pingCodeId;

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    @Schema(description = "标签信息")
    public static class TagInfoVO implements Serializable {
        @Schema(description = "标签编码", example = "tag_ego_speed")
        private String tagCode;
        @Schema(description = "标签名称", example = "自车速度")
        private String tagName;
        @Schema(description = "标签值", example = "80.5")
        private String tagValue;
        @Schema(description = "标签路径", example = "cate_ego.cate_ego_basic_status.tag_ego_speed")
        private String tagPath;
        @Schema(description = "类别路径名称", example = "自车状态.自车速度")
        private String categoryNamePath;
    }

    /**
     * GT 预热状态明细项（gt_preheat_status jsonb 原文中 value 的结构化表达）
     */
    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    @Schema(description = "GT 预热状态明细项")
    public static class GtPreheatStatusItemRespVO implements Serializable {
        @Schema(description = "预热状态（READY/PENDING/RUNNING/FAILED 等）", example = "READY")
        private String status;
        @Schema(description = "预热错误信息（无错误时为 null）")
        private String error;
    }
}
