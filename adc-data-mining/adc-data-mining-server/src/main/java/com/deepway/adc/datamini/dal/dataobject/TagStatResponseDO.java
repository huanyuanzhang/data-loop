package com.deepway.adc.datamini.dal.dataobject;

import lombok.Data;

/**
 * 标签统计结果数据对象
 */
@Data
public class TagStatResponseDO {

    private String clipId;
    private String tagCode;
    private String tagName;
    private String tagValue;
}
