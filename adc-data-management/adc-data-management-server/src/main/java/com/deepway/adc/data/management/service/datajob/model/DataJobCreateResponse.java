package com.deepway.adc.data.management.service.datajob.model;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * 作业创建响应
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class DataJobCreateResponse {

    private Long id;
    private String reqJobId;
    private Integer status;
}
