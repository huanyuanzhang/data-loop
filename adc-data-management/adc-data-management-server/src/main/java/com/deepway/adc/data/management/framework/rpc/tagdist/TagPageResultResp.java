package com.deepway.adc.data.management.framework.rpc.tagdist;

import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.Data;

/**
 * 外部标签统计接口通用分页包装：{"data": {...}, "errCode": 0, "errMsg": .., "requestId": ..}
 *
 * @param data 单页数据载荷
 */
@Data
public class TagPageResultResp<T> {

    private T data;

    /**
     * 外层错误码（0 成功），非 0 时 errMsg 给出原因
     */
    @JsonProperty("errCode")
    private Long errCode;

    private String errMsg;

    private String requestId;

}
