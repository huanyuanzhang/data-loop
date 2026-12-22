package com.deepway.adc.data.management.service.datajob.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;
import java.time.LocalDate;
import java.util.Date;

/**
 * 源数据索引表 (data_raw_index)
 */
@TableName(value = "data_raw_index")
@AllArgsConstructor
@NoArgsConstructor
@Data
@Builder
public class DataRawIndexDO implements Serializable {

    @TableId(type = IdType.AUTO)
    private Long id;

    /**
     * 租户编号
     */
    private Long tenantId;

    /**
     * 车标识 VIN
     */
    private String carId;

    /**
     * 车标识类型 (VIN、V_MODEL_NAME)
     */
    private String carIdType;

    /**
     * 所在日
     */
    private LocalDate dataDay;


    /**
     * 数据类型 (cloud、agent)
     */
    private String locationType;

    /**
     * agentId
     */
    private String locationAgent;

    /**
     * 磁盘挂载路径
     */
    private String diskMountPath;

    /**
     * 数据路径
     */
    private String dataPath;

    /**
     * 数据位置
     */
    private String location;

    /**
     * 数据产生时间
     */
    private Date dataTime;

    /**
     * 文件大小
     */
    private Long dataSize;

    /**
     * 数据类型 (CAN、VIDEO、BAG)
     */
    private String dataType;


    /**
     * 文件名
     */
    private String dataName;

    /**
     * 文件扩展
     */
    private String dataExt;

    /**
     * 文件摘要
     */
    private String dataMd5;

    /**
     * 数据软件版本
     */
    private String dataSoftVersion;


    /**
     * 数据结束时间
     */
    private Date dataEndTime;

    /**
     * 数据扩展属性
     */
    private String dataExtAttr;

    /**
     * 状态 1:存在    0: 不存在
     */
    private Integer status;

    /**
     * 数据最后同步事件
     */
    private Date lastSyncTime;

    /**
     * 创建时间
     */
    private Date createTime;

    /**
     * 更新时间
     */
    private Date updateTime;
}
