package com.deepway.adc.data.collection.framework.pingcode.core;

import lombok.Data;

import java.io.Serializable;

/**
 * PingCode 分页/包装响应。
 */
@Data
public class PingCodeResult<T> implements Serializable {

    private T values;
    private T data;
    private Integer pageIndex;
    private Integer pageSize;
    private Integer total;

    public T unwrap() {
        return values != null ? values : data;
    }

}
