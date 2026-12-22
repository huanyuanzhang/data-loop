package com.deepway.adc.datamini.dal.mapper.selectdb.dto;

import lombok.Data;

@Data
public class TagProgressRow {
    private String tagCode;
    private String tagValue;
    private String isTagged;
    private Long taggedClipCnt;
    private Long taggedValuedClipCnt;
    private Long taggedFrameCnt;
}
