package com.deepway.adc.datamini.dal.dataobject;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.framework.mybatis.core.dataobject.BaseDO;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.ToString;

/**
 * 产物数据对象，对应 {@code dm_artifact} 表。
 *
 * <p>Clip 详情拉取时按 clip_id + artifact_type 查询 GT 产物地址；⚠️ 只读，写入由数据接入链路负责。</p>
 */
@TableName("dm_artifact")
@Data
@ToString(callSuper = true)
public class ArtifactDO {

    /** 主键 */
    @TableId
    private Long id;
    /** 所属 Clip 主键（dm_clip.id） */
    private Long clipId;
    /** 产物类型：对应 ArtifactTypeEnum 的 code */
    private String artifactType;
    /** 产物名称（label_status 的 taskType key 与之匹配） */
    private String artifactName;
    /** 存储地址 */
    private String storageUri;
    /** 拷贝状态：见 {@link com.deepway.adc.datamini.enums.ArtifactStatusEnum} */
    private String status;
}
