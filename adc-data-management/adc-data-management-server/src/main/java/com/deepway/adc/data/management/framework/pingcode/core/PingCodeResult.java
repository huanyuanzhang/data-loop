package com.deepway.adc.data.management.framework.pingcode.core;

import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.Data;

import java.io.Serializable;

/**
 * PingCode 分页/包装响应。
 */
@Data
public class PingCodeResult<T> implements Serializable {

    private T values;
    private T data;

    @JsonProperty("page_index")
    private Integer pageIndex;

    @JsonProperty("page_size")
    private Integer pageSize;

    private Integer total;

    public T unwrap() {
        return values != null ? values : data;
    }
}
