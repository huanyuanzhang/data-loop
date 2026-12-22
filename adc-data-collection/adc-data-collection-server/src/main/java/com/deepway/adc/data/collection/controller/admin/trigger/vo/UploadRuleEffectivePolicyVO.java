package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/**
 * 上传规则引擎在某个事件上「实际生效」的上传策略：引擎 defaults 与规则覆盖配置（ovr）合成后的结果。
 * <p>
 * 事件上报时合成并快照到 {@code trigger_event.upload_rule_policy}，后续建任务、定时补偿、人工重传
 * 都读这份快照而非重新匹配，保证同一事件的判定前后一致且可复现。
 * 字段语义与 {@link UploadRuleDefaultsVO} 一一对应，只是去掉了「跟随全局」这一层。
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Schema(description = "管理后台 - 上传规则引擎合成后的生效策略")
public class UploadRuleEffectivePolicyVO {

    @Schema(description = "命中的引擎 ID，为空表示未命中任何引擎、按内置默认策略处理")
    private Long engineId;

    @Schema(description = "命中的引擎名称，仅用于排查时人工识别")
    private String engineName;

    @Schema(description = "是否命中引擎：false 表示走内置默认策略")
    private Boolean matched;

    @Schema(description = "允许回传的数据源/传感器 key 列表，为空表示不做数据源过滤")
    private List<String> sensors;

    @Schema(description = "上传限制列表，为空表示不限量")
    private List<UploadRuleLimitVO> limits;

    @Schema(description = "生效周期，已在匹配阶段判定过，快照保留用于排查")
    private UploadRuleScheduleVO schedule;

    @Schema(description = "Topic 组禁止上传列表，多个 topic 用逗号分隔，文件的 topics 命中任一则跳过上传")
    private String topicBlacklist;

    @Schema(description = "是否上传文件")
    private Boolean uploadFile;

    @Schema(description = "是否记录事件")
    private Boolean recordEvent;

    @Schema(description = "是否创建 PingCode 工单")
    private Boolean createPingcode;

    /**
     * 三个开关的统一取值口径：只有显式配 false 才关闭。
     * <p>
     * 快照为 JSONB，上线前入库的历史事件没有这些字段，读取时会是 null，
     * 按开启处理才不会让存量事件因缺字段而被静默丢弃数据。
     */
    public boolean allowsRecordEvent() {
        return !Boolean.FALSE.equals(recordEvent);
    }

    public boolean allowsUploadFile() {
        return !Boolean.FALSE.equals(uploadFile);
    }

    public boolean allowsCreatePingcode() {
        return !Boolean.FALSE.equals(createPingcode);
    }
}
