package com.deepway.adc.data.management.service.dataset.sync.support;

import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONObject;
import com.deepway.adc.data.management.util.StoragePathUtil;

/**
 * _SYNC_SUCCESS 版本标记的构建与校验（目标存储 SDK 调用由调用方完成，本类只管 JSON 与 key）。
 * 标记是版本副本的完成依据：缺字段 / 值不匹配均视为无效，不能判整版本已完成。
 */
public final class SyncSuccessMarker {

    public static final String SCHEMA_VERSION = "dataset-sync/v1";
    public static final String MARKER_FILE_NAME = "_SYNC_SUCCESS";

    private SyncSuccessMarker() {
    }

    /**
     * 标记 key：版本目录下一级
     */
    public static String markerKey(String versionDirKey) {
        return StoragePathUtil.join(versionDirKey, MARKER_FILE_NAME);
    }

    public static String buildMarker(String datasetNo, String versionNo, String targetRegion,
                                     String taskNo, String manifestChecksum, long clipCount) {
        JSONObject json = new JSONObject(true);
        json.put("schema_version", SCHEMA_VERSION);
        json.put("dataset_no", datasetNo);
        json.put("version_no", versionNo);
        json.put("target_region", targetRegion);
        json.put("task_no", taskNo);
        json.put("manifest_checksum", manifestChecksum);
        json.put("clip_count", clipCount);
        json.put("completed_at", java.time.Instant.now().toString());
        return json.toJSONString();
    }

    /**
     * 逐字段校验标记有效性；clipCount 与本次冻结输入（版本 itemCount）一致才算有效
     */
    public static boolean isValid(String markerJson, String datasetNo, String versionNo,
                                  String targetRegion, String manifestChecksum, long expectedClipCount) {
        if (markerJson == null || markerJson.isBlank()) {
            return false;
        }
        try {
            JSONObject json = JSON.parseObject(markerJson);
            return SCHEMA_VERSION.equals(json.getString("schema_version"))
                    && datasetNo != null && datasetNo.equals(json.getString("dataset_no"))
                    && versionNo != null && versionNo.equals(json.getString("version_no"))
                    && targetRegion != null && targetRegion.equals(json.getString("target_region"))
                    && manifestChecksum != null && manifestChecksum.equals(json.getString("manifest_checksum"))
                    && json.getLong("clip_count") != null
                    && json.getLong("clip_count") == expectedClipCount;
        } catch (Exception e) {
            return false;
        }
    }
}
