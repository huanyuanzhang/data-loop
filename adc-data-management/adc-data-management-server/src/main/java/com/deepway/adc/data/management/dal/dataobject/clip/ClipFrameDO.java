package com.deepway.adc.data.management.dal.dataobject.clip;

import com.baomidou.mybatisplus.annotation.KeySequence;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.data.management.framework.mybatis.PostgresJsonbStringListTypeHandler;
import com.deepway.adc.framework.tenant.core.db.TenantBaseDO;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.ToString;

import java.util.List;

/**
 * CLIP 对齐帧索引 DO，对应 {@code dm_clip_frame}。
 *
 * <p>一行 = 一个 CLIP，存 label_10hz/index.json 里 {@code frames[].frame_id} 的全量帧号（约 300 个）。
 * 同一 CLIP 再来一次标准化回调（standardization_version 变化）覆盖同一行，不保留历史版本。</p>
 *
 * <p>数据来源两条：clip-standardize-callback 消息实时写入、管理后台手动触发的历史刷数。
 * 租户与 {@code dm_clip} 一致，由写入方按 CLIP 归属租户显式带出。</p>
 */
@TableName(value = "dm_clip_frame", autoResultMap = true)
@KeySequence("dm_clip_frame_seq")
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class ClipFrameDO extends TenantBaseDO {

    /** 主键，由 dm_clip_frame_seq 生成。 */
    @TableId
    private Long id;
    /** CLIP 全名，与 dm_clip.clip_no 同值，联合唯一索引 uk_dm_clip_frame_tenant_clip_no 的组成列，同时是覆盖写入的定位键。 */
    private String clipNo;
    /** 产出该帧索引的标准化版本号，如 20261012154537833；消息链路取 outputs.standardization_version，刷数链路取 latest.json 的 version。 */
    private String standardizationVersion;
    /** 帧号列表，JSONB 字符串数组，取 index.json 的 frames[].frame_id（帧级，不是 channels 下的同名键），保持文件里的原顺序；19 位数字按字符串存避免精度丢失。 */
    @TableField(typeHandler = PostgresJsonbStringListTypeHandler.class)
    private List<String> frameIds;
}
