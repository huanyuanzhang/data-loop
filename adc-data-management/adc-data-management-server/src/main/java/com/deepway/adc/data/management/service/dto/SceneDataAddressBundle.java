package com.deepway.adc.data.management.service.dto;

import lombok.Builder;
import lombok.Data;

/**
 * 数据平台场景数据地址集合。
 */
@Data
@Builder
public class SceneDataAddressBundle {

    private SceneDataAddress alg;
    private SceneDataAddress pnc;
    private SceneDataAddress can;
    private SceneDataAddress log;
}
