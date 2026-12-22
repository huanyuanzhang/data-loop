package com.deepway.adc.data.management.service.datajob.model;

import lombok.AllArgsConstructor;
import lombok.Data;

/**
 * 状态关注发送结果
 */
@AllArgsConstructor
@Data
public class SendFollowResult {
    boolean success;
    boolean overflowCount;
    boolean overflowDuration;
}
