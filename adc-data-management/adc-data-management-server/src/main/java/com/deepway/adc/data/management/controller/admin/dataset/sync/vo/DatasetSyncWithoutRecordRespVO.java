package com.deepway.adc.data.management.controller.admin.dataset.sync.vo;

import lombok.Data;

import java.util.List;

/**
 * 内部·未同步 Clip 清单判定 Response VO（nextCursor=null 即遍历结束，不返回 has_more）
 */
@Data
public class DatasetSyncWithoutRecordRespVO {

    private List<ClipItem> list;

    private Long nextCursor;

    @Data
    public static class ClipItem {

        private String clipNo;

        private String storageUri;
    }
}
