package com.deepway.adc.data.management.dto;

import lombok.Data;

import java.io.Serializable;

/**
 * 通用 ID + 状态 DTO.
 */
@Data
public class IdStatusDTO implements Serializable {

    private static final long serialVersionUID = 1L;

    private Long id;

    private Integer status;

}
