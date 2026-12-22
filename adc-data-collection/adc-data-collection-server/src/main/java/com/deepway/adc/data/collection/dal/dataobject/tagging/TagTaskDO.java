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
import java.time.LocalDateTime;

/**
 * 打标作业 DO，对应 {@code dc_tag_task}。
 *
 * <p>选车后按服务端 Asia/Shanghai 当前日期按需创建的执行上下文：
 * 一辆车 + 一个业务日期 + 一名打标人员，归属由 access_code_id 决定。</p>
 */
@TableName(value = "dc_tag_task", autoResultMap = true)
@KeySequence("dc_tag_task_seq")
@TenantIgnore
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class TagTaskDO extends BaseDO {

    /** 作业ID，由 dc_tag_task_seq 生成。 */
    @TableId
    private Long id;
    /** 所属打标计划ID，关联 dc_tag_plan.id。 */
    private Long planId;
    /** 作业名称，默认「车编号 日期 打标人」拼接，可改。 */
    private String taskName;
    /** 采集车编号，如 E2521_2286。 */
    private String vehicleNo;
    /** 打标所属业务日期，Asia/Shanghai 自然日。 */
    private LocalDate bizDate;
    /** 打标人员用户名。 */
    private String tagger;
    /** 建作业时使用的访问码ID，关联 dc_tag_access_code.id；同码复用作业、异码互斥据此判定。 */
    private Long accessCodeId;
    /** 作业状态：1进行中，2已提交，3已作废。见 TagTaskStatusEnum。 */
    private Integer taskStatus;
    /** 未作废打标记录数冗余计数，统计 record_status IN (1,2)。 */
    private Integer recordCount;
    /** 首条记录开始时间，毫秒时间戳，无记录为空。 */
    private Long firstRecordTime;
    /** 末条记录结束时间，毫秒时间戳，无记录为空。 */
    private Long lastRecordTime;
    /** 提交时间，未提交为空。 */
    private LocalDateTime submitTime;
    /** 备注。 */
    private String remark;
}
