package com.deepway.adc.data.management.enums.slice;

import lombok.AllArgsConstructor;
import lombok.Getter;

@Getter
@AllArgsConstructor
public enum SliceDataTypeEnum {
    BAG("bag"),
    EBAG("ebag"),
    ;

    private final String dataType;

}
