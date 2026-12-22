package com.deepway.adc.data.management.dto;

import lombok.Data;

import java.io.Serializable;
import java.util.Map;

/**
 * Clip 信息 DTO
 */
@Data
public class ClipDTO implements Serializable {

    private static final long serialVersionUID = 1L;

    /**
     * Clip 业务编号：clip_{vehicle_id}_{YYYYMMDD}_{start}_{end}
     */
    private String clipNo;

    /**
     * Clip 存储路径
     */
    private String clipPath;

    /**
     * 业务来源：COLLECTION | TRIGGER | PINGCODE | MANUAL | MINING
     */
    private String sourceType;

    /**
     * 业务来源 ID（PingCode ID）
     */
    private String sourceRefId;

    /**
     * 数据来源类型：RAW_DATA | SLICE_DATA
     */
    private String cutSourceType;

    /**
     * 数据来源 ID，多个逗号分隔
     */
    private String cutSourceId;

    /**
     * 车辆 ID
     */
    private String vehicleId;

    /**
     * 时长（秒）
     */
    private Integer durationSec;

    /**
     * 质检状态：UNKNOWN | PASS | WARNING | FAIL
     */
    private String qualityStatus;

    /**
     * 处理状态：SEGMENTED | STANDARDIZING | STANDARDIZED | FAILED
     */
    private String processStatus;

    /**
     * 标注状态明细透传：{taskType: 明细}，明细含 status（1=标注中 2=已验收）、gtPath、deliveryDate 等
     */
    private Map<String, Object> labelStatus;

}
