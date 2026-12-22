package com.deepway.adc.data.management.dal.dataobject.trigger;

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
 * 触发数据文件 DO
 */
@TableName(value = "dm_trigger_data", autoResultMap = true)
@KeySequence("dm_trigger_data_seq")
@Data
@EqualsAndHashCode(callSuper = true)
public class TriggerDataDO extends TenantBaseDO {

    /**
     * 主键ID
     */
    @TableId(type = IdType.AUTO)
    private Long id;

    private String triggerDataNo;

    /**
     * 事件ID
     */
    private String eventId;


    /**
     * 触发器ID
     */
    private String triggerId;

    /**
     * 触发器名称
     */
    private String triggerName;

    /**
     * 任务ID
     */
    private String taskId;

    /**
     * 车辆ID
     */
    private String vehicleId;

    /**
     * 车架号
     */
    private String vin;

    /**
     * 文件路径（车端原始路径）
     */
    private String filePath;

    /**
     * 文件名
     */
    private String fileName;

    /**
     * 文件类型
     */
    private String fileType;

    /**
     * 数据类型
     */
    private String dataType;

    /**
     * OSS路径
     */
    @NormalizeStoragePath
    private String ossPath;

    /**
     * 文件大小，单位字节
     */
    private Long fileSize;

    /**
     * 触发时间
     */
    private LocalDateTime triggerTime;

    /**
     * pingCodeId
     */
    private String pingCodeId;

    /**
     * pingCode编码
     */
    private String pingCodeNo;

}
