package com.deepway.adc.data.management.service.datajob.model.payload;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.NoArgsConstructor;

/**
 * 作业下发 ACK payload（Agent → 云端）
 * Agent 收到 JOB_DISPATCH 后返回的确认/失败响应
 */
@EqualsAndHashCode(callSuper = true)
@AllArgsConstructor
@NoArgsConstructor
@Data
public class ReportJobAckPayload extends AckPayload {

    private AckData data;

    @lombok.Data
    public static class AckData {
        private Long jobId;
    }
}
