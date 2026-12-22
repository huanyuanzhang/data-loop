package com.deepway.adc.data.collection.dal.dataobject.trigger;

import com.baomidou.mybatisplus.annotation.FieldFill;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

/**
 * 上传规则引擎配额用量 DO：一行一个「引擎 × 规则 × 自然周期」的已用额度。
 * <p>
 * 配额口径是整个引擎下所有车辆的总回传次数/大小，不按车辆细分。
 * 换周期即写入新行，因此不需要清零定时任务；历史周期的行保留下来即为用量审计记录。
 * 本域不做逻辑删除，引擎删除时由 engine_id 的 ON DELETE CASCADE 连带物理删行。
 */
@TableName(value = "trigger_upload_rule_quota_usage")
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class UploadRuleQuotaUsageDO {

    @TableId(type = IdType.AUTO)
    private Long id;

    /**
     * 所属引擎 ID，对应 trigger_upload_rule_engine.id。
     */
    private Long engineId;

    /**
     * 规则 ID，对应 trigger_def.trigger_id，与引擎规则子表同为配额统计维度。
     */
    private String triggerId;

    /**
     * 统计周期，存 {@code UploadRuleLimitPeriod} 的 code：day/week/month。
     */
    private String period;

    /**
     * 自然周期标识：day=2026-09-15、week=2026-W37、month=2026-09。
     */
    private String periodKey;

    /**
     * 本周期已消耗的回传次数。
     */
    private Integer usedCount;

    /**
     * 本周期已回传的数据量，单位字节。
     */
    private Long usedSize;

    private Long tenantId;

    private String creator;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createTime;

    private String updater;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updateTime;

}
