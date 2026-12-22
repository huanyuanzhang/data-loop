package com.deepway.adc.datamini.controller.vo.tag;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 标签树版本元数据响应 VO，不直接暴露原始快照 JSON。
 */
@Schema(description = "管理后台 - 标签树版本 Response VO")
@Data
public class TagVersionRespVO {

    @Schema(description = "标签树版本编码。")
    private String versionCode;

    @Schema(description = "标签树版本名称。")
    private String versionName;

    @Schema(description = "标签树版本状态：0草稿，1待审核，2已发布，3已驳回，4已废弃。")
    private Integer status;

    @Schema(description = "审核驳回原因。")
    private String rejectReason;

    @Schema(description = "审核人。")
    private String reviewer;

    @Schema(description = "审核时间。")
    private LocalDateTime reviewTime;

    @Schema(description = "是否为当前上线版本，1 表示是，0 表示否。")
    private Integer isActive;

    @Schema(description = "版本说明。")
    private String description;

    @Schema(description = "版本上线时间。")
    private LocalDateTime publishedTime;

    @Schema(description = "版本创建人。")
    private String creator;

    @Schema(description = "版本创建时间。")
    private LocalDateTime createTime;

    @Schema(description = "版本最后更新人名称。")
    private String updater;

    @Schema(description = "版本最后更新时间。")
    private LocalDateTime updateTime;

}
