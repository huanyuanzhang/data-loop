package com.deepway.adc.data.management.enums.slice;

import lombok.AllArgsConstructor;
import lombok.Getter;

@Getter
@AllArgsConstructor
public enum SliceDataModuleNameEnum {
    ALG("alg"),
    PNC("pnc"),
    ;

    private final String dataType;

}
