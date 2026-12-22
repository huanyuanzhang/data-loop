package com.deepway.adc.data.management.repository.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import lombok.experimental.Accessors;

import java.io.Serializable;
import java.util.Date;

/**
 * 任务事件表。
 */
@TableName(value = "rt_task_events")
@Data
@AllArgsConstructor
@NoArgsConstructor
@Builder
@Accessors(chain = true)
public class RtTaskEventsDO implements Serializable {

    @TableField(exist = false)
    private static final long serialVersionUID = 1L;

    /** 主键 */
    @TableId(type = IdType.AUTO)
    private Long id;

    /** 事件标题 */
    private String eventTitle;

    /** 事件发生时间 */
    private Date eventTime;

    /** 0:启用, 1:删除 */
    private Integer status;

    /** 创建时间 */
    private Date createTime;

    /** 更新时间 */
    private Date updateTime;

    /** 问题唯一标识 */
    private String issueKey;

    /** PingCode bug id */
    private String pingcodeBugId;

    /** PingCode 项目 ID */
    private String projectId;

    /** 数据地址 */
    private String dataAddress;

    /** 数据状态，1：等待数据；2：数据关联中；3：关联完成 */
    private Integer dataStatus;

    /** 车辆标识 */
    private String vin;

    /** 数据任务同步状态 */
    private Integer dataJobSyncStatus;

    /** 数据任务失败时的错误原因 */
    private String dataJobErrorMessage;

    /** PingCode 工作项来源（tui/trigger） */
    private String source;

    /** Bug级别（A/B/C） */
    private String bugLevel;
}
