package com.deepway.adc.data.collection.controller.admin.tagging.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 人员访问码新增 / 修改 Request VO。
 *
 * <p>访问码是人员级凭证，不绑定计划；accessCode 明文由运营给定或系统生成，全表唯一。</p>
 */
@Schema(description = "管理后台 - 人员访问码新增/修改 Request VO")
@Data
public class TagAccessCodeSaveReqVO {

    @Schema(description = "访问码ID，修改时必填")
    private Long id;

    @Schema(description = "8 位访问码，大写字母+数字；不传则系统生成")
    @Size(max = 16, message = "访问码不能超过 16 个字符")
    private String accessCode;

    @Schema(description = "绑定的打标人员姓名", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotBlank(message = "打标人员不能为空")
    @Size(max = 64, message = "打标人员不能超过 64 个字符")
    private String tagger;

    @Schema(description = "过期时间", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotNull(message = "过期时间不能为空")
    private LocalDateTime expireTime;

    @Schema(description = "备注")
    @Size(max = 512, message = "备注不能超过 512 个字符")
    private String remark;
}
