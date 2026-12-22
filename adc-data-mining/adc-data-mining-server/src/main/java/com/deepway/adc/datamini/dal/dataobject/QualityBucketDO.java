package com.deepway.adc.datamini.dal.dataobject;

/**
 * 质量分布桶：一行对应一个质量状态分组。
 */
public record QualityBucketDO(String qualityStatus, long count) {
}
