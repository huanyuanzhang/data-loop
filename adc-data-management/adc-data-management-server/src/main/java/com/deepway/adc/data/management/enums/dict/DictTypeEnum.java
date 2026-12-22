package com.deepway.adc.data.management.enums.dict;

import lombok.AllArgsConstructor;
import lombok.Getter;

@Getter
@AllArgsConstructor
public enum DictTypeEnum {
    SLICE_DATA_STATUS("slice_data_status"),
    SLICE_DATA_QC_STATUS("slice_data_qc_status"),
    RAW_DATA_STATUS("raw_data_status"),
    RAW_DATA_UPLOAD_STATUS("raw_data_upload_status"),
    ;

    private final String dictType;

}
