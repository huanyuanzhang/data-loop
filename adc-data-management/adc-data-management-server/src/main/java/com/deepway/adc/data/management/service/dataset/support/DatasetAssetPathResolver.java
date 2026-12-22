package com.deepway.adc.data.management.service.dataset.support;

import com.deepway.adc.data.management.framework.biz.config.DataBizProperties;
import com.deepway.adc.data.management.util.StoragePathUtil;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * 数据集 BOS 路径解析器
 */
@Component
@RequiredArgsConstructor
public class DatasetAssetPathResolver {

    private final DataBizProperties dataBizProperties;

    /**
     * 资产桶 manifest.json 的 object key
     */
    public String manifestKey(String datasetNo, String versionNo) {
        return assetPrefix(datasetNo, versionNo) + "manifest.json";
    }

    /**
     * 资产桶 items.parquet 的 object key
     */
    public String itemsKey(String datasetNo, String versionNo) {
        return assetPrefix(datasetNo, versionNo) + "items.parquet";
    }

    /**
     * 资产桶 statistics.json 的 object key
     */
    public String statisticsKey(String datasetNo, String versionNo) {
        return assetPrefix(datasetNo, versionNo) + "statistics.json";
    }

    /**
     * 资产桶完整 BOS URI
     */
    public String manifestUri(String datasetNo, String versionNo) {
        return StoragePathUtil.buildUri("bos", dataBizProperties.getDatasetAssetBucket(), manifestKey(datasetNo, versionNo));
    }

    private String assetPrefix(String datasetNo, String versionNo) {
        return StoragePathUtil.normalizeDirectory(StoragePathUtil.join("datasets", datasetNo, versionNo));
    }

}
