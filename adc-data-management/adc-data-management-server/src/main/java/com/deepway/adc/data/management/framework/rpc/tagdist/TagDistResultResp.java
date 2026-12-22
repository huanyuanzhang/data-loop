package com.deepway.adc.data.management.framework.rpc.tagdist;

import lombok.Data;

import java.util.List;

/**
 * 数据集标签分布接口返回包装：外部接口结构为 {"data": [...]}
 */
@Data
public class TagDistResultResp {

    private List<TagDistItemResp> data;

}
