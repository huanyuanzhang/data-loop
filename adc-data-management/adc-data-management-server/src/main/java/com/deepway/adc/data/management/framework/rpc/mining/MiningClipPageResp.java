package com.deepway.adc.data.management.framework.rpc.mining;

import lombok.Data;

import java.util.List;

/**
 * 挖掘服务 - 挖掘任务 clip 分页响应
 */
@Data
public class MiningClipPageResp {

    /**
     * 当前页 clip 编号列表
     */
    private List<String> clipNos;

    /**
     * 当前页码
     */
    private Integer pageNum;

    /**
     * 每页条数
     */
    private Integer pageSize;

    /**
     * 符合条件的 clipNo 总数
     */
    private Long total;

    /**
     * 总页数
     */
    private Integer totalPages;

}
