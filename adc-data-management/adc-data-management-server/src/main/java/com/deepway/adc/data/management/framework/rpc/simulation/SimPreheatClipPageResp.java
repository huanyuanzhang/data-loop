package com.deepway.adc.data.management.framework.rpc.simulation;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.Data;

import java.util.List;

/**
 * 仿真平台数据集版本预热 clip 明细分页响应（游标分页，nextCursor 为 null 表示已取完）
 */
@Data
@JsonIgnoreProperties(ignoreUnknown = true)
public class SimPreheatClipPageResp {

    private String datasetNo;

    private String versionNo;

    private List<Item> list;

    private Long nextCursor;

    @Data
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class Item {

        /**
         * 数据集条目 ID（对应 dm_dataset_item.id，回写主键）
         */
        private Long itemId;

        /**
         * 条目编号（CLIP 条目即 clipNo）
         */
        private String itemNo;

        /**
         * clip 预热状态
         */
        private Clip clip;

        /**
         * 各标注类型（task_type）的 GT 预热状态
         * 字段名用 gtList：gt 是 OGNL 运算符关键字，MyBatis #{} 表达式 it.gt 解析失败
         */
        @JsonProperty("gt")
        private List<Gt> gtList;
    }

    @Data
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class Clip {

        /**
         * NONE | PENDING | RUNNING | READY | FAILED
         */
        private String status;

        private String error;

        private String updatedAt;
    }

    @Data
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class Gt {

        /**
         * 标注类型（task_type，如 occ / od），作为 gt_preheat_status 的 JSON key
         */
        private String labelType;

        /**
         * NONE | PENDING | RUNNING | READY | FAILED
         */
        private String status;

        private String error;

        private String updatedAt;
    }
}
