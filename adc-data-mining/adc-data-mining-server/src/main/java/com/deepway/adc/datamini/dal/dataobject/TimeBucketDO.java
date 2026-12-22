package com.deepway.adc.datamini.dal.dataobject;

/**
 * 时间分布桶：一行对应一个时间分组。
 */
public record TimeBucketDO(String timeLabel, String start, String end, long count) {
}
