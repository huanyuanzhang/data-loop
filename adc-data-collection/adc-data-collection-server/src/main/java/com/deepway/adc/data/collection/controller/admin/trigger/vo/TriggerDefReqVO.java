package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import com.deepway.adc.data.collection.enums.trigger.TriggerPriority;
import lombok.Data;

@Data
public class TriggerDefReqVO {

    private String triggerId;

    private String name;

    private String description;

    private String triggerType;

    private TriggerPriority priority;

    private String ownerTeam;

    private Boolean enabled;
}
