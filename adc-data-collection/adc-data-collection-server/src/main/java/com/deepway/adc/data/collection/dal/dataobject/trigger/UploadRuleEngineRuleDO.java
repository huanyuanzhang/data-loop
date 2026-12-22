package com.deepway.adc.data.collection.dal.dataobject.trigger;

import com.baomidou.mybatisplus.annotation.FieldFill;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.UploadRuleItemVO;
import com.deepway.adc.data.collection.framework.mybatis.typehandler.PostgresJsonbTypeHandler;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

/**
 * 上传规则引擎规则子表 DO：一行一条「引擎 × 规则」关联，覆盖配置以 JSONB 整体保存。
 * <p>
 * 独立成表是为了事件上报时能按 engine_id + trigger_id 直接命中规则行，无需解析主表 JSONB 数组；
 * 本域不做逻辑删除，引擎删除时连带物理删行，但引擎更新时按 trigger_id 差异写入，不随保存清空重建；
 * ovr 中未自定义的 section 仍回落引擎 defaults，合成逻辑见第二步事件处理链路。
 */
@TableName(value = "trigger_upload_rule_engine_rule", autoResultMap = true)
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class UploadRuleEngineRuleDO {

    @TableId(type = IdType.AUTO)
    private Long id;

    /**
     * 所属引擎 ID，对应 trigger_upload_rule_engine.id。
     */
    private Long engineId;

    /**
     * 关联的规则 ID，对应 trigger_def.trigger_id。
     */
    private String triggerId;

    @TableField(typeHandler = PostgresJsonbTypeHandler.class)
    private UploadRuleItemVO.Override ovr;

    private Long tenantId;

    private String creator;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createTime;

    private String updater;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updateTime;

}
