package com.deepway.adc.data.collection.dal.dataobject.trigger;

import com.baomidou.mybatisplus.annotation.FieldFill;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.UploadRuleEffectivePolicyVO;
import com.deepway.adc.data.collection.framework.driveraudio.vo.DriverAudioRecordVO;
import com.deepway.adc.data.collection.framework.mybatis.typehandler.PostgresJsonbMapTypeHandler;
import com.deepway.adc.data.collection.framework.mybatis.typehandler.PostgresJsonbListTypeHandler;
import com.deepway.adc.data.collection.framework.mybatis.typehandler.PostgresJsonbStringListTypeHandler;
import com.deepway.adc.data.collection.framework.mybatis.typehandler.PostgresJsonbTypeHandler;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import com.deepway.adc.data.collection.enums.trigger.TriggerEventStatus;
import io.swagger.v3.oas.annotations.media.Schema;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

/**
 * 车端上报的Trigger事件 DO
 */
@TableName(value = "trigger_event", autoResultMap = true)
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TriggerEventDO {

    @TableId(type = IdType.AUTO)
    private Long id;

    private String eventId;

    @TableField(typeHandler = PostgresJsonbStringListTypeHandler.class)
    private List<String> refEventIds;

    private String vehicleId;

    /**
     * 车端上报的车辆编号（body.vehicle_id），如 E2521_2287。
     * 与 Kafka 消息外层 vin（底盘号 vehicleId）不同，该字段为业务车号。
     */
    private String reportedVehicleId;

    private String triggerId;

    private String triggerName;

    private String configId;

    private String configVersion;

    /**
     * 触发该事件的规则版本。
     */
    private Integer triggerVersion;

    private LocalDateTime triggerTime;

    private String priority;

    private String sceneDesc;

    @TableField(typeHandler = PostgresJsonbMapTypeHandler.class)
    private Map<String, Object> vehicleStateJson;

    /**
     * 从对应规则版本获取的上传策略快照。
     */
    @TableField(typeHandler = PostgresJsonbMapTypeHandler.class)
    private Map<String, Object> uploadPolicy;

    @TableField(typeHandler = PostgresJsonbListTypeHandler.class)
    private List<Map<String, Object>> fileListJson;

    /**
     * 匹配到的驾驶员语音记录（JSONB），支持多条。
     */
    @TableField(typeHandler = PostgresJsonbListTypeHandler.class)
    private List<DriverAudioRecordVO> audioRecordsJson;

    @Schema(description = "事件状态")
    private TriggerEventStatus eventStatus;

    private String pingcodeId;

    private String pingcodeNo;

    private String pingcodeCreateReason;

    /**
     * 已分配的 PingCode 工单责任人 user id，事件合并完成时分配。
     * 非空表示已分配，防止重复分配。
     */
    private String pingcodeAssigneeId;

    @TableField(exist = false)
    @Schema(description = "PingCode 工单链接")
    private String pingcodeUrl;

    /**
     * 事件上报时从心跳表快照的车型（trigger_vehicle_heartbeat.vehicle_type）。
     */
    private String vehicleType;

    /**
     * 事件上报时从心跳表快照的车辆软件版本，如 {"ADCU1":"3.0.4_test8"}。
     */
    @TableField(typeHandler = PostgresJsonbMapTypeHandler.class)
    private Map<String, Object> softwareVersion;

    /**
     * 上报时命中的上传规则引擎 ID，对应 trigger_upload_rule_engine.id；
     * 为空表示未命中任何引擎（含心跳缺失拿不到车型/版本），按内置默认策略处理。
     */
    private Long uploadRuleEngineId;

    /**
     * 命中的引擎 defaults 与规则覆盖配置合成后的生效策略快照。
     * <p>
     * 引擎配置随时可变，后续定时补偿建任务、人工重传都读这份快照而非重新匹配，
     * 否则同一事件前后两次判定会不一致，也无法复现当时为什么没上传。
     */
    @TableField(typeHandler = PostgresJsonbTypeHandler.class)
    private UploadRuleEffectivePolicyVO uploadRulePolicy;

    private Boolean uploadTaskCreated;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createTime;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updateTime;

    private Boolean deleted;

}
