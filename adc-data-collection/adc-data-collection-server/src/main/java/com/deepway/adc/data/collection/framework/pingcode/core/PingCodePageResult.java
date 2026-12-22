package com.deepway.adc.data.collection.framework.pingcode.core;

import com.fasterxml.jackson.annotation.JsonAlias;
import lombok.Data;

import java.util.List;

/**
 * PingCode 分页结果。
 */
@Data
public class PingCodePageResult<T> {

    @JsonAlias("page_size")
    private int pageSize;

    @JsonAlias("page_index")
    private int pageIndex;

    private int total;

    private List<T> values;

}
