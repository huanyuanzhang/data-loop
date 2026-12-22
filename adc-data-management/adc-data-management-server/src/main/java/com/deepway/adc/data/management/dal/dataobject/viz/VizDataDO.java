package com.deepway.adc.data.management.dal.dataobject.viz;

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
 * 可视化数据 DO
 */
@TableName(value = "dm_viz_data", autoResultMap = true)
@KeySequence("dm_viz_data_seq")
@Data
@EqualsAndHashCode(callSuper = true)
public class VizDataDO extends TenantBaseDO {

    @TableId(type = IdType.AUTO)
    private Long id;

    /**
     * 可视化数据编号
     */
    private String vizNo;

    /**
     * 类型
     */
    private String type;

    /**
     * 来源类型
     */
    private String sourceType;

    /**
     * 来源ID
     */
    private String sourceId;

    /**
     * 可视化数据格式
     */
    private String vizFormat;

    /**
     * 可视化数据路径
     */
    @NormalizeStoragePath
    private String vizDataPath;

    /**
     * 可视化数据版本
     */
    private String vizDataVersion;

    /**
     * 文件大小
     */
    private Long fileSize;

    /**
     * 转换工具
     */
    private String convertTool;

    /**
     * 转换配置（JSONB）
     */
    private String convertConfig;

    /**
     * 转换状态
     */
    private String convertStatus;

    /**
     * 转换开始时间
     */
    private LocalDateTime convertStartTime;

    /**
     * 转换结束时间
     */
    private LocalDateTime convertEndTime;

    /**
     * 流水线实例ID
     */
    private Long pipelineInstanceId;

    /**
     * 流水线任务ID
     */
    private Long pipelineTaskId;

    /**
     * 流水线实例编码
     */
    private String pipelineInstanceCode;

}
