package com.deepway.adc.data.collection.dal.dataobject.tagging;

import com.baomidou.mybatisplus.annotation.KeySequence;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.framework.mybatis.core.dataobject.BaseDO;
import com.deepway.adc.framework.tenant.core.aop.TenantIgnore;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.ToString;

import java.time.LocalDate;

/**
 * 打标时段记录 DO，对应 {@code dc_tag_record}，人工在线打标的核心事实表。
 *
 * <p>时间范围左闭右开、绝对毫秒时间戳；biz_date / end_biz_date 仅供管理筛选，不参与 CLIP 匹配。
 * 无业务唯一键，并发正确性由 Redis HSETNX + Lua 承担。</p>
 */
@TableName(value = "dc_tag_record", autoResultMap = true)
@KeySequence("dc_tag_record_seq")
@TenantIgnore
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class TagRecordDO extends BaseDO {

    /** 记录ID，由 dc_tag_record_seq 生成。 */
    @TableId
    private Long id;
    /** 所属打标作业ID，关联 dc_tag_task.id。 */
    private Long taskId;
    /** 所属打标计划ID冗余，便于按计划筛选。 */
    private Long planId;
    /** 来源计划明细按钮ID，关联 dc_tag_plan_item.id；实时打点溯源用，补录可为空。 */
    private Long planItemId;
    /** 标签定义编码，关联 infra_tag_definition.tag_code。 */
    private String tagCode;
    /** 标签定义名称快照。 */
    private String tagName;
    /** 标签值，ENUM 为枚举名称，BOOL 为 true / false。 */
    private String tagValue;
    /** 标签值类型快照：ENUM / BOOL。 */
    private String valueType;
    /** 采集车编号冗余，来自作业，比对查询的等值条件。 */
    private String vehicleNo;
    /** 开始业务日期，取 start_time 在 Asia/Shanghai 的自然日，仅供管理筛选。 */
    private LocalDate bizDate;
    /** 结束业务日期，取 end_time-1 在 Asia/Shanghai 的自然日，跨天时与 biz_date 不同。 */
    private LocalDate endBizDate;
    /** 标签生效开始时间，绝对毫秒时间戳。 */
    private Long startTime;
    /** 标签生效结束时间，绝对毫秒时间戳，左闭右开。 */
    private Long endTime;
    /** 时长毫秒数冗余，等于 end_time - start_time，上限 86400000。 */
    private Long durationMs;
    /** 记录状态：1待筛选（不参与匹配），2已筛选（参与匹配），3已作废。见 TagRecordStatusEnum。 */
    private Integer recordStatus;
    /** 录入方式：1实时打点，2手工补录。见 TagInputModeEnum。 */
    private Integer inputMode;
    /** 打标人员用户名冗余，来自作业。 */
    private String tagger;
    /** 客户端上报扩展信息 JSON 文本，含 clientRequestId、客户端时刻、时钟偏移，用于幂等与偏差监控，不参与比对。 */
    private String clientExt;
}
