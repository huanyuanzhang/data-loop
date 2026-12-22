package com.deepway.adc.datamini.service.dto.tagger;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

/**
 * 数仓返回的缺口候选项（D-02 / D-03）。
 * <p>
 * 数仓 T+1 发现的待处理缺口行，应用侧按当前配置复核后增量补入。
 * 数仓侧 SQL 实际查询暂未对接，本类先作为方法入口的结构化参数。
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class WarehouseGapCandidate {

    /** 上游业务编号（dm_clip.clip_no） */
    private String clipNo;

    /** 目标 Tagger ID */
    private Long taggerId;

    /** 目标版本（数仓侧按当时 ACTIVE 版本填入） */
    private String version;

    /** clip 创建时间（冗余，用于 gap 行初始化） */
    private LocalDateTime clipCreatedAt;

    /** 来源类型（冗余，用于 gap 行初始化） */
    private String sourceType;
}
