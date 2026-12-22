package com.deepway.adc.data.management.dal.dataobject.dataset;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.KeySequence;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 数据集血缘关系 DO
 */
@TableName(value = "dm_dataset_lineage", autoResultMap = true)
@KeySequence("dm_dataset_lineage_seq")
@Data
public class DatasetLineageDO {

    @TableId(type = IdType.AUTO)
    private Long id;

    /**
     * 上游版本 ID（dataset_version.id）
     */
    private Long fromVersionId;

    /**
     * 下游版本 ID（dataset_version.id）
     */
    private Long toVersionId;

    /**
     * 关系类型：ANNOTATED | SPLIT
     */
    private String relationType;

    /**
     * 外部引用类型：ANNOTATION_TASK | TRAINING_JOB | EVAL_JOB | SIM_JOB | MINING_JOB
     */
    private String externalRefType;

    /**
     * 外部引用 ID（标注任务号 / 作业 ID）
     */
    private String externalRefId;

    /**
     * 转换配置（JSONB）：导出批次、划分策略、返工原因、工具版本等
     */
    private String transformConfig;

    private LocalDateTime createTime;

}
