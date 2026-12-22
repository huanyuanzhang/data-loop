package com.deepway.adc.data.collection.dal.dataobject.trigger;

import com.baomidou.mybatisplus.annotation.FieldFill;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.UploadRuleDefaultsVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.UploadRuleSoftwareVersionVO;
import com.deepway.adc.data.collection.framework.mybatis.typehandler.PostgresJsonbStringListTypeHandler;
import com.deepway.adc.data.collection.framework.mybatis.typehandler.PostgresJsonbTypeHandler;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 上传规则引擎主表 DO：一行一个引擎，软件版本范围与全局默认配置以 JSONB 保存。
 * <p>
 * 规则明细拆到子表 {@code trigger_upload_rule_engine_rule}（一行一条「引擎 × 规则」关联），
 * 事件上报时按车型 + 软件版本匹配引擎后，再按 engine_id + trigger_id 直接命中规则行。
 */
@TableName(value = "trigger_upload_rule_engine", autoResultMap = true)
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class UploadRuleEngineDO {

    @TableId(type = IdType.AUTO)
    private Long id;

    private String name;

    private Boolean enabled;

    @TableField(typeHandler = PostgresJsonbStringListTypeHandler.class)
    private List<String> vehicleTypes;

    @TableField(typeHandler = PostgresJsonbTypeHandler.class)
    private UploadRuleSoftwareVersionVO softwareVersion;

    @TableField(typeHandler = PostgresJsonbTypeHandler.class)
    private UploadRuleDefaultsVO defaults;

    private Long tenantId;

    private String creator;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createTime;

    private String updater;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updateTime;

}
