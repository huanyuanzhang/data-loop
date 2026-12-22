package com.deepway.adc.data.collection.dal.dataobject.trigger;

import com.baomidou.mybatisplus.annotation.FieldFill;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.data.collection.framework.mybatis.typehandler.PostgresJsonbMapTypeHandler;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;
import java.util.Map;

/**
 * Trigger 事件操作历史 DO。
 */
@TableName(value = "trigger_event_history", autoResultMap = true)
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TriggerEventHistoryDO {

    @TableId(type = IdType.AUTO)
    private Long id;

    private String eventId;

    private String vehicleId;

    private String taskId;

    private String filePath;

    private String operation;

    private String status;

    /**
     * 记录级别：info/success/warning/error，见 {@link com.deepway.adc.data.collection.enums.trigger.TriggerHistoryLevel}
     */
    private String level;

    private String message;

    @TableField(typeHandler = PostgresJsonbMapTypeHandler.class)
    private Map<String, Object> detailJson;

    private LocalDateTime occurredAt;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createTime;

}
