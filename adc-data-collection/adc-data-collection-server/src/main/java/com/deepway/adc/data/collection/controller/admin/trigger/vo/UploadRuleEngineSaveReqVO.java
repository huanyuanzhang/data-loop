package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import lombok.Data;

import java.util.List;

/**
 * 上传规则引擎创建/更新 Request VO，创建与更新共用。
 * <p>
 * 更新为部分更新语义：字段为 null 表示本次不修改，仅覆盖显式传入的字段，创建时的必填由前端保证。
 * 显式传入的嵌套对象仍会级联校验其内部字段（传了就要传完整）。
 */
@Data
@Schema(description = "管理后台 - 上传规则引擎创建/更新 Request VO")
public class UploadRuleEngineSaveReqVO {

    @Schema(description = "引擎名称，全局唯一；更新时不传表示不修改")
    private String name;

    @Schema(description = "是否启用；创建时不传由数据库默认启用，更新时不传表示不修改")
    private Boolean enabled;

    @Schema(description = "适用车型列表，如 DW-C01；更新时不传表示不修改")
    private List<String> vehicleTypes;

    @Valid
    @Schema(description = "适用软件版本范围；更新时不传表示不修改")
    private UploadRuleSoftwareVersionVO softwareVersion;

    @Valid
    @Schema(description = "全局默认配置；更新时不传表示不修改")
    private UploadRuleDefaultsVO defaults;

    @Valid
    @Schema(description = "选择的规则列表；更新时不传或传空数组表示不修改，传非空则以其为准按 triggerId 差异更新：已有规则修改覆盖配置、新规则插入、本次未传的 triggerId 删除")
    private List<UploadRuleItemVO> rules;
}
