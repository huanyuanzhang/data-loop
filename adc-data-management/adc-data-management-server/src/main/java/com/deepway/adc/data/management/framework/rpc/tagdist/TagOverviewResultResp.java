package com.deepway.adc.data.management.framework.rpc.tagdist;

import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.Data;

import java.util.List;

/**
 * 数据集标签总览接口返回包装：外部接口结构为
 * {"data": {"totalNum": .., "pageSize": .., "pageNum": .., "rows": [...]}, "errCode": 0, "errMsg": .., "requestId": ..}
 */
@Data
public class TagOverviewResultResp {

    private TagOverviewData data;

    /**
     * 外层错误码（0 成功），非 0 时 errMsg 给出原因
     */
    @JsonProperty("errCode")
    private Long errCode;

    private String errMsg;

    private String requestId;

    @Data
    public static class TagOverviewData {

        @JsonProperty("totalNum")
        private Long totalNum;

        @JsonProperty("pageSize")
        private Integer pageSize;

        @JsonProperty("pageNum")
        private Integer pageNum;

        private List<TagOverviewItemResp> rows;

    }

}
