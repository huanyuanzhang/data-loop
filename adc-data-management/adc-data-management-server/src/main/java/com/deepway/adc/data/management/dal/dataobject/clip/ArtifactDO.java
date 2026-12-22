package com.deepway.adc.data.management.dal.dataobject.clip;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.KeySequence;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.data.management.framework.mybatis.core.NormalizeStoragePath;
import com.deepway.adc.framework.tenant.core.db.TenantBaseDO;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 产物 DO
 */
@TableName(value = "dm_artifact", autoResultMap = true)
@KeySequence("dm_artifact_seq")
@Data
@EqualsAndHashCode(callSuper = true)
public class ArtifactDO extends TenantBaseDO {

    @TableId(type = IdType.AUTO)
    private Long id;

    /**
     * 产物类型，如 raw.bag / clip.mcap / parsed.camera 等
     */
    private String artifactType;

    /**
     * 产物名称
     */
    private String artifactName;

    /**
     * 存储 URI
     */
    @NormalizeStoragePath
    private String storageUri;

    /**
     * 存储格式：db3 | ebag | mcap | json | zip | yaml | pcd | jpg | bin
     */
    private String storageFormat;

    /**
     * 文件大小（字节）
     */
    private Long sizeBytes;

    /**
     * 校验和（SHA256）
     */
    private String checksum;

    /**
     * 所属 Clip ID（Clip 归属时使用）
     */
    private Long clipId;

    /**
     * 非 Clip 归属类型：RUN | BAG | DATASET_VERSION
     */
    private String ownerType;

    /**
     * 非 Clip 归属 ID
     */
    private String ownerId;

    /**
     * 产生此产物的 Pipeline 实例 ID
     */
    private Long pipelineInstanceId;

    /**
     * 产生此产物的 Pipeline 实例编码
     */
    private String pipelineInstanceCode;

    /**
     * 生产者版本
     */
    private String producerVersion;

    /**
     * 状态：AVAILABLE | EXPIRED | CORRUPTED | DEPRECATED
     */
    private String status;

    /**
     * 元数据（JSONB）
     */
    private String metadata;

}
