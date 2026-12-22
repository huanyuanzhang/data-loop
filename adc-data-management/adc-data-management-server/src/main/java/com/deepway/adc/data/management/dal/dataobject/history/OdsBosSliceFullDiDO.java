package com.deepway.adc.data.management.dal.dataobject.history;

import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDate;
import java.time.LocalDateTime;

/**
 * BOS切片全量数据 DO
 */
@TableName(value = "ods_bos_slice_full_di", autoResultMap = true)
@Data
public class OdsBosSliceFullDiDO {

    private LocalDate dt;

    private String dataId;

    private LocalDateTime bosUploadTime;

    private String dataType;

    private String fileName;

    private String filePath;

    private String fileFormat;

    private Long fileSize;

    private String etag;

    private String vin;

    private String sensorSn;

    private String status;

    private LocalDateTime createTime;

}
