package com.deepway.adc.data.management.service.datajob.model;

import lombok.Data;

import java.util.Date;

/**
 * MQ 延迟重试消息基类
 */
@Data
public class RetryDelayMqMessage {

    Date startTime;
    int count;
    int delaySec;
    int delayLevel;
    String policyId;

    public RetryDelayMqMessage() {}

    public RetryDelayMqMessage(Date startTime) { this.startTime = startTime; }

    public RetryDelayMqMessage(int count) { this.count = count; }

    public boolean yesFirst() { return 0 == count; }
}
