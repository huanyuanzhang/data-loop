package com.deepway.adc.data.management.dal.dataobject.dataset;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.KeySequence;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.data.management.framework.mybatis.core.NormalizeStoragePath;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 数据集条目 DO
 */
@TableName(value = "dm_dataset_item", autoResultMap = true)
@KeySequence("dm_dataset_item_seq")
@Data
public class DatasetItemDO {

    @TableId(type = IdType.AUTO)
    private Long id;

    /**
     * 数据集 ID
     */
    private Long datasetId;

    /**
     * 版本 ID
     */
    private Long versionId;

    /**
     * 条目类型
     */
    private String itemType;

    /**
     * 条目引用 ID
     */
    private Long itemRefId;

    /**
     * 条目编号
     */
    private String itemNo;

    /**
     * 状态：AVAILABLE | ...
     */
    private String status;

    /**
     * 条目校验和
     */
    private String itemChecksum;

    /**
     * 负载数据（JSONB）
     */
    private String payload;

    /**
     * 存储 URI
     */
    @NormalizeStoragePath
    private String storageUri;

    /**
     * 条目大小（字节）：CLIP 条目取其 AVAILABLE clip.raw_segment 产物大小之和，冗余用于版本大小聚合
     */
    private Long itemSizeBytes;

    /**
     * 发布日期（版本发布日期，格式 yyyyMMdd，如 20260911）；版本未发布时为空，复制版本时沿用源条目值
     */
    private String pt;

    /**
     * clip 预热状态（仿真平台）：NONE | PENDING | RUNNING | READY | FAILED，未预热为空
     */
    private String preheatStatus;

    /**
     * GT 预热状态（JSONB）：key=labelType，value={"status":"READY","error":null}，未预热为空
     */
    private String gtPreheatStatus;

    /**
     * 创建人（登录用户 ID；无登录态的机器调用为空）
     */
    private String creator;

    private LocalDateTime createTime;

    private LocalDateTime updateTime;

    /**
     * 删除标识（历史遗留字段，恒为 0；条目按既有口径物理删除，不走逻辑删除）
     */
    private Integer deleted;

}
