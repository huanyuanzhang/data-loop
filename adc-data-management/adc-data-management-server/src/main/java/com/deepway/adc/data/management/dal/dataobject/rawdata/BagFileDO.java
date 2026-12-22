package com.deepway.adc.data.management.dal.dataobject.rawdata;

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
 * Bag 文件分片 DO
 */
@TableName(value = "dm_bag_file", autoResultMap = true)
@KeySequence("dm_bag_file_seq")
@Data
@EqualsAndHashCode(callSuper = true)
public class BagFileDO extends TenantBaseDO {

    @TableId(type = IdType.AUTO)
    private Long id;

    /**
     * 关联 raw_data.id
     */
    private Long rawDataId;

    /**
     * 分片序号（0-based）
     */
    private Integer seqIndex;

    /**
     * 文件名
     */
    private String fileName;

    /**
     * 文件级 URI
     */
    @NormalizeStoragePath
    private String fileUri;

    /**
     * 该分片起始时间
     */
    private LocalDateTime startTime;

    /**
     * 该分片结束时间
     */
    private LocalDateTime endTime;

    /**
     * 文件大小（字节）
     */
    private Long sizeBytes;

    /**
     * SHA256 校验和
     */
    private String checksum;

    /**
     * 上传状态：PENDING/UPLOADING/SUCCESS/FAILED
     */
    private String uploadStatus;

}
