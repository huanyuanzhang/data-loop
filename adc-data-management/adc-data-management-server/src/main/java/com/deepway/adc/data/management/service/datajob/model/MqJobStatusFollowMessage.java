package com.deepway.adc.data.management.service.datajob.model;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.NoArgsConstructor;

/**
 * MQ 作业状态关注消息
 */
@EqualsAndHashCode(callSuper = true)
@NoArgsConstructor
@AllArgsConstructor
@Data
public class MqJobStatusFollowMessage extends RetryDelayMqMessage {

    String followType;
    String reqJobId;
    Long reqJobRowId;
    Integer reqStatus;
    Long jobId;
    Integer status;
    Integer sceneDataStatus;
    Integer lookStatus;

    MqJobStatusFollowMessage(java.util.Date startTime) {
        super(startTime);
    }
}
