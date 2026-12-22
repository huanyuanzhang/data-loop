package com.deepway.adc.datamini.dal.dataobject.tag;

import com.baomidou.mybatisplus.annotation.FieldStrategy;
import com.baomidou.mybatisplus.annotation.KeySequence;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.datamini.dal.typehandler.PostgreSqlJsonbTypeHandler;
import com.deepway.adc.framework.mybatis.core.dataobject.BaseDO;
import com.deepway.adc.framework.tenant.core.aop.TenantIgnore;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.ToString;
import org.apache.ibatis.type.JdbcType;

import java.time.LocalDateTime;

/**
 * 标签修改记录 DO，对应 {@code infra_tag_modify_record} 表。
 *
 * <p>表列存用户修改后的新值 + 修改前的旧值（{@link #tagValueOld}，原始行定位键）；
 * 修改前的整行原貌在确认写回阶段抓拍进 {@link #sourceSnapshot}。
 * 本期（提交落库）写新值+旧值列，不写快照。</p>
 */
@TableName(value = "infra_tag_modify_record", autoResultMap = true)
@KeySequence("infra_tag_modify_record_seq")
@TenantIgnore
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class TagModifyRecordDO extends BaseDO {

    /** PostgreSQL 主键由修改记录序列生成。 */
    @TableId
    private Long id;
    /** Clip 编号，对应 {@code infra_tag_result.entity_id}。 */
    private String clipNo;
    private String tagCode;
    /** 后端按 tagCode 反查标签定义回填，可空。 */
    private String tagName;
    /** 修改后的新值，DELETE 操作为 NULL。 */
    private String tagValue;
    /** NUMBER 类型的数值列（结果表双写约束），由 tagValue 解析。 */
    private Double tagValueNum;
    /** 修改/删除前的旧值（原始行定位键）；CREATE 为 NULL，UPDATE/DELETE 必填；与键共同构成反馈身份。 */
    private String tagValueOld;
    /** NUMBER 旧值数值列（结果表 tag_value_num 镜像），由 tagValueOld 解析；非 NUMBER 为 NULL。 */
    private Double tagValueNumOld;
    /** 值类型：ENUM / NUMBER / BOOL，取标签定义的类型。 */
    private String valueType;
    /** 区间起，统一纳秒；CREATE/UPDATE 为新区间，DELETE 为被删除目标的原区间。 */
    private Long startTime;
    /** 区间止，统一纳秒；CREATE/UPDATE 为新区间，DELETE 为被删除目标的原区间。 */
    private Long endTime;
    /** 帧级目标标识；无目标时为 NULL，查重与合并均按「无目标只比无目标」隔离。 */
    private String targetId;
    /** 操作类型：1新增，2修改，3删除。 */
    private Integer operationType;
    /** 记录状态：1待确认，2已生效，3已撤销。 */
    private Integer recordStatus;
    /** 业务键指纹（业务键的 SHA-256），在途幂等。 */
    private String identityHash;
    /** 确认写回时抓拍的原行数组（JSONB），定位删除+审计溯源；CREATE 为 NULL，本期不写。 */
    @TableField(jdbcType = JdbcType.OTHER, typeHandler = PostgreSqlJsonbTypeHandler.class,
            updateStrategy = FieldStrategy.ALWAYS)
    private String sourceSnapshot;
    /** 操作人ID，登录态解析所得，前端不可伪造。 */
    private Long operatorId;
    /** 操作人名称（登录昵称）。 */
    private String operatorName;
    /** 更新人姓名（最近一次变更该记录的操作人昵称：覆盖废弃/确认/撤销），与 updater（更新人ID）配对。 */
    private String updaterName;
    /** 确认生效时间。 */
    private LocalDateTime confirmTime;
    /** 修改原因。 */
    private String remark;
}
