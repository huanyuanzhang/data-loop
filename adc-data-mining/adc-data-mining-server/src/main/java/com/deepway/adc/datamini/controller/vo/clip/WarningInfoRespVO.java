package com.deepway.adc.datamini.controller.vo.clip;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;
import java.util.List;

/**
 * 查询告警信息（标签维度路由提示，设计文档 4.1）
 * <p>
 * 约定告警码：
 * <ul>
 *   <li>20001 未知 tagCode（两列 OR 兜底，若实际为帧级标签会漏召）</li>
 *   <li>20002 多范围 tagCode（按兼容方式合并检索）</li>
 * </ul>
 * 20004 / 20005 为错误（非告警），经 ErrorInfoRespVO 返回。
 */
@Schema(description = "查询告警信息")
@Data
@NoArgsConstructor
@AllArgsConstructor
public class WarningInfoRespVO implements Serializable {

    @Schema(description = "告警码", example = "20001")
    private String warningCode;

    @Schema(description = "告警文案（如实反映后果）")
    private String message;

    @Schema(description = "涉及的 tagCode 列表")
    private List<String> items;

}
