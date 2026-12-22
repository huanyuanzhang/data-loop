package com.deepway.adc.data.collection.dal.dataobject.trigger;

import com.baomidou.mybatisplus.annotation.FieldFill;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerFailurePauseThresholdVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerRetryStrategyVO;
import com.deepway.adc.data.collection.enums.trigger.TriggerConfigReleasePhase;
import com.deepway.adc.data.collection.enums.trigger.TriggerConfigReleaseStatus;
import com.deepway.adc.data.collection.enums.trigger.TriggerSoftwareVersionCompareOperator;
import com.deepway.adc.data.collection.enums.trigger.TriggerSoftwareVersion;
import com.deepway.adc.data.collection.framework.mybatis.typehandler.PostgresJsonbStringListTypeHandler;
import com.deepway.adc.data.collection.framework.mybatis.typehandler.PostgresJsonbTypeHandler;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;
import java.util.List;

/**
 * Trigger 配置发布批次 DO
 */
@TableName(value = "trigger_config_release", autoResultMap = true)
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TriggerConfigReleaseDO {

    @TableId(type = IdType.AUTO)
    private Long id;

    private String releaseBatch;

    private String configId;

    private Integer version;

    private String vehicleType;

    /**
     * 本次发布适用的软件版本，批次创建时从 trigger_config 主表取最新值快照，批次内各阶段下发共用。
     */
    private TriggerSoftwareVersion softwareVersion;

    /**
     * 本次发布软件版本比较目标，批次创建时从 trigger_config 主表取最新值快照。
     */
    private String minSoftwareVersion;

    /**
     * 本次发布软件版本比较符，批次创建时从 trigger_config 主表取最新值快照。
     */
    private TriggerSoftwareVersionCompareOperator softwareVersionCompareOperator;

    /**
     * 批次当前所处的发布阶段：先灰度，灰度成功后转正式。
     */
    private TriggerConfigReleasePhase releasePhase;

    /**
     * 当前阶段的发布车辆数，进入正式阶段时按正式车辆范围重算。
     */
    private Integer totalVehicles;

    private Integer successCount;

    private Integer failureCount;

    /**
     * 灰度阶段的失败暂停阈值，进入正式阶段后保留不变供追溯。
     */
    @TableField(typeHandler = PostgresJsonbTypeHandler.class)
    private TriggerFailurePauseThresholdVO grayFailurePauseThreshold;

    /**
     * 灰度阶段的单车重试策略。
     */
    @TableField(typeHandler = PostgresJsonbTypeHandler.class)
    private TriggerRetryStrategyVO grayRetryStrategy;

    /**
     * 灰度阶段的配置生效时间。
     */
    private LocalDateTime grayEffectiveTime;

    /**
     * 正式阶段的失败暂停阈值，正式发布未传时从灰度阶段复制。
     */
    @TableField(typeHandler = PostgresJsonbTypeHandler.class)
    private TriggerFailurePauseThresholdVO formalFailurePauseThreshold;

    /**
     * 正式阶段的单车重试策略，正式发布未传时从灰度阶段复制。
     */
    @TableField(typeHandler = PostgresJsonbTypeHandler.class)
    private TriggerRetryStrategyVO formalRetryStrategy;

    /**
     * 正式阶段的配置生效时间，正式发布未传时从灰度阶段复制。
     */
    private LocalDateTime formalEffectiveTime;

    private String grayTag;

    /**
     * 下发范围：VEHICLE_IDS（指定车辆，默认）或 VEHICLE_TYPE（按车型全量下发）。
     * 仅正式阶段生效，历史批次为 null 视为 VEHICLE_IDS。
     */
    private String deliveryScope;

    /**
     * 黑名单车辆 ID 列表，仅 VEHICLE_TYPE 模式生效，列表中的车辆不纳入下发。
     */
    @TableField(typeHandler = PostgresJsonbStringListTypeHandler.class)
    private List<String> excludedVehicleIds;

    private TriggerConfigReleaseStatus status;

    private String pausedReason;

    private Long tenantId;

    private String creator;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createTime;

    private String updater;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updateTime;

    private Boolean deleted;

}
