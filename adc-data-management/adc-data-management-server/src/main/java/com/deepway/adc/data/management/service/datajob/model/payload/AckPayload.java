package com.deepway.adc.data.management.service.datajob.model.payload;

import com.deepway.adc.data.management.service.datajob.enums.ErrorCode;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * ACK 响应 payload
 */
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Data
public class AckPayload implements Payload {

    private String status;
    private String code;
    private String message;

    public static AckPayload error(String code, String message) {
        return AckPayload.builder().status("error").code(code).message(message).build();
    }

    public static AckPayload success() {
        return AckPayload.builder().status("success").code(ErrorCode.SUCCESS.getCode()).message(ErrorCode.SUCCESS.getDesc()).build();
    }

    public boolean yesSuccess() {
        return "success".equals(status) || ErrorCode.SUCCESS.getCode().equals(code);
    }
}
