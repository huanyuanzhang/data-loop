package com.deepway.adc.data.management.framework.rpc.tagdist;

import lombok.Data;

import java.util.List;

/**
 * 外部标签统计接口单页数据载荷
 *
 * @param rows 单页行数据
 */
@Data
public class TagPageData<T> {

    private Long totalNum;

    private Integer pageSize;

    private Integer pageNum;

    private List<T> rows;

}
