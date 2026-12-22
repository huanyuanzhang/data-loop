package com.deepway.adc.data.management.dal.dataobject.clip;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.KeySequence;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 产物血缘关系 DO
 */
@TableName(value = "dm_artifact_lineage", autoResultMap = true)
@KeySequence("dm_artifact_lineage_seq")
@Data
public class ArtifactLineageDO {

    @TableId(type = IdType.AUTO)
    private Long id;

    /**
     * 输入产物 ID（父节点）
     */
    private Long fromArtifactId;

    /**
     * 输出产物 ID（子节点）
     */
    private Long toArtifactId;

    /**
     * 关系类型：DERIVED_FROM | VERSION_OF
     */
    private String relationType;

    private LocalDateTime createTime;

}
