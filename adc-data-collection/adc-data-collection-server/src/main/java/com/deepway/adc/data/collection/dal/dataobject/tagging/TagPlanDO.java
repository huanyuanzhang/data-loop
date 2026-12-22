package com.deepway.adc.data.collection.dal.dataobject.tagging;

import com.baomidou.mybatisplus.annotation.KeySequence;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.data.collection.framework.mybatis.typehandler.PostgresJsonbStringListTypeHandler;
import com.deepway.adc.framework.mybatis.core.dataobject.BaseDO;
import com.deepway.adc.framework.tenant.core.aop.TenantIgnore;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.ToString;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

/**
 * 打标计划 DO，对应 {@code dc_tag_plan}。
 *
 * <p>运营圈选标签值、车辆白名单、日期范围后一次生成，拥有唯一共享链接（plan_no）。</p>
 */
@TableName(value = "dc_tag_plan", autoResultMap = true)
@KeySequence("dc_tag_plan_seq")
@TenantIgnore
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class TagPlanDO extends BaseDO {

    /** 计划ID，由 dc_tag_plan_seq 生成。 */
    @TableId
    private Long id;
    /** 计划号，32 位 URL-safe 随机串，兼作共享链接路径令牌；重置链接时换新值使旧 URL 失效。 */
    private String planNo;
    /** 计划名称。 */
    private String planName;
    /** 创建 / 最后修改时的上线标签树版本编码，作为该计划下记录写 infra_tag_result 的 tag_tree_version 来源。 */
    private String tagTreeVersion;
    /** 车辆白名单，JSONB 数组，打标人员只能从中选车。 */
    @TableField(typeHandler = PostgresJsonbStringListTypeHandler.class)
    private List<String> vehicleScope;
    /** 可打标日期范围起。 */
    private LocalDate dateFrom;
    /** 可打标日期范围止。 */
    private LocalDate dateTo;
    /** 计划状态：2进行中，5已关闭。见 TagPlanStatusEnum。 */
    private Integer planStatus;
    /** 可选的计划关闭提醒时间，不作为链接有效期。 */
    private LocalDateTime expireTime;
    /** 标签明细项数量冗余计数，增删明细时同事务同步。 */
    private Integer itemCount;
    /** 备注。 */
    private String remark;
}
