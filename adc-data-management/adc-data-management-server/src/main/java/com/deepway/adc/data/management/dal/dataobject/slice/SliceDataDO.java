package com.deepway.adc.data.management.dal.dataobject.slice;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.KeySequence;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.data.management.framework.mybatis.core.NormalizeStoragePath;
import com.deepway.adc.framework.tenant.core.db.TenantBaseDO;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.time.LocalDateTime;

/**
 * 切片数据 DO
 */
@TableName(value = "dm_slice_data", autoResultMap = true)
@KeySequence("dm_slice_data_seq") // 用于 Oracle、PostgreSQL、Kingbase、DB2、H2 数据库的主键自增。如果是 MySQL 等数据库，可不写。
@Data
@EqualsAndHashCode(callSuper = true)
public class SliceDataDO extends TenantBaseDO {

    @TableId(type = IdType.AUTO)
    private Long id;

    private String sliceDataNo;

    private Long rawDataId;

    private Long collectTaskId;

    private Long collectRecordId;

    private String fileName;

    private String fileType;

    private String dataType;

    private Long size;

    @NormalizeStoragePath
    private String filePath;

    private String vehicleId;

    private String collectDate;

    private String moduleName;

    private String agentName;

    private LocalDateTime startTime;

    private LocalDateTime endTime;

    private Integer durationSec;

    private String sliceJobId;

    private Integer sliceTotalTime;

    private Long unzipSize;

    private String metadataJson;

    private String sliceJobJson;

    private String status;

    /**
     * 流水线失败原因（成功时置空）
     */
    private String errorMessage;

    private String qcStatus;

    @NormalizeStoragePath
    private String qcReportPath;

    private String pingCodeId;

    private String pingCodeNo;

    private String pingCodeTitle;

    private Long pingCodeIssueTime;

    @NormalizeStoragePath
    private String unzipPath;

}
