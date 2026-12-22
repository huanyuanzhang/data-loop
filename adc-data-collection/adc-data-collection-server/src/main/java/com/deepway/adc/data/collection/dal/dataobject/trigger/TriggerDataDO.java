package com.deepway.adc.data.collection.dal.dataobject.trigger;

import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 触发数据文件 DO（只读视图）。
 * <p>
 * 对应 adc-data-management 维护的 dm_trigger_data 表，与本项目共用同一数据库。
 * 合并模块处理完成后会在该表落记录，本项目据此判断事件/任务的「合并完成」状态，
 * 仅做存在性查询，禁止任何写操作。
 */
@TableName("dm_trigger_data")
@Data
public class TriggerDataDO {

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
