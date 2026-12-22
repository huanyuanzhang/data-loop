package com.deepway.adc.data.collection.framework.driveraudio.vo;

import lombok.Data;

import java.util.List;

/**
 * 语音平台分页数据。
 */
@Data
public class DriverAudioPageData {

    private Integer pageNo;
    private Integer pageSize;
    private Integer totalPage;
    private Integer totalRows;
    private List<DriverAudioRecordVO> rows;

}