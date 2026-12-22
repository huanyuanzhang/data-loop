package com.deepway.adc.data.collection.dal.dataobject.trigger;

import com.baomidou.mybatisplus.annotation.FieldFill;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerRetryStrategyVO;
import com.deepway.adc.data.collection.enums.trigger.TriggerConfigDeliveryStatus;
import com.deepway.adc.data.collection.enums.trigger.TriggerConfigReleasePhase;
import com.deepway.adc.data.collection.enums.trigger.TriggerSoftwareVersionCompareOperator;
import com.deepway.adc.data.collection.enums.trigger.TriggerSoftwareVersion;
import com.deepway.adc.data.collection.framework.mybatis.typehandler.PostgresJsonbMapTypeHandler;
import com.deepway.adc.data.collection.framework.mybatis.typehandler.PostgresJsonbTypeHandler;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;
import java.util.Map;

/**
 * 配置版本下发记录 单车版 DO
 */
@TableName(value = "trigger_config_delivery", autoResultMap = true)
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TriggerConfigDeliveryDO {

    @TableId(type = IdType.AUTO)
    private Long id;

    private String deliveryId;

    private String releaseBatch;

    /**
     * 该下发记录所属的发布阶段，同一批次同一车辆在灰度、正式两个阶段各自一条记录。
     */
    private TriggerConfigReleasePhase releasePhase;

    private String configId;

    private Integer version;

    /**
     * 发布时快照的车端回滚目标配置 ID（当时该车生效配置），回滚时取用。
     */
    private String rollbackConfigId;

    /**
     * 发布时快照的车端回滚目标配置版本（当时该车生效配置），回滚时取用。
     */
    private Integer rollbackVersion;

    private String vehicleId;

    private String vehicleType;

    /**
     * 配置适用的软件版本，从发布批次（trigger_config_release）快照而来，批次创建时取配置主表最新值。
     */
    private TriggerSoftwareVersion softwareVersion;

    /**
     * 软件版本比较目标，从发布批次（trigger_config_release）快照而来。
     */
    private String minSoftwareVersion;

    /**
     * 软件版本比较符，从发布批次（trigger_config_release）快照而来。
     */
    private TriggerSoftwareVersionCompareOperator softwareVersionCompareOperator;

    private String messageId;

    private TriggerConfigDeliveryStatus deliveryStatus;

    private String ackStatus;

    private Integer activeVersion;

    private String engineVersion;

    /**
     * 车辆生效时的软件版本快照，取自心跳 software_versions，记录下发时车辆实际运行的软件版本。
     */
    @TableField(typeHandler = PostgresJsonbMapTypeHandler.class)
    private Map<String, Object> effectiveSoftwareVersion;

    private Integer retryCount;

    @TableField(typeHandler = PostgresJsonbTypeHandler.class)
    private TriggerRetryStrategyVO retryStrategyJson;

    private LocalDateTime nextRetryAt;

    private LocalDateTime effectiveTime;

    private String errorReason;

    private LocalDateTime sentAt;

    private LocalDateTime ackAt;

    private Long tenantId;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createTime;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updateTime;

    private Boolean deleted;

}
