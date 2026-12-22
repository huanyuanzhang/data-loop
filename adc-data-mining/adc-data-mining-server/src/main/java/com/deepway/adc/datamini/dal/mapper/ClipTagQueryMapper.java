package com.deepway.adc.datamini.dal.mapper;

import com.deepway.adc.datamini.dal.dataobject.ClipDO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.time.Instant;
import java.util.List;

/**
 * Clip 打标概览查询 Mapper（PostgreSQL dm_clip，G3 Clip 查询页）
 * <p>
 * 独立于既有 {@link ClipMapper}：仅提供按 clip_no / source_type / 时间范围的基础分页，
 * 打标状态由服务层补充查询 clip_tag_status。
 */
@Mapper
public interface ClipTagQueryMapper {

    /**
     * Clip 基础分页（deleted=0；clipNo 精确匹配、sourceType 精确匹配、时间范围闭区间）
     */
    List<ClipDO> selectClipPage(@Param("clipNo") String clipNo,
                                @Param("sourceType") String sourceType,
                                @Param("startTime") Instant startTime,
                                @Param("endTime") Instant endTime,
                                @Param("limit") int limit,
                                @Param("offset") int offset);

    /**
     * Clip 基础分页总数（同条件）
     */
    long countClipPage(@Param("clipNo") String clipNo,
                       @Param("sourceType") String sourceType,
                       @Param("startTime") Instant startTime,
                       @Param("endTime") Instant endTime);

    /**
     * 按业务编号查单个 clip（deleted=0；判定引擎 / 缺口写入入口查询）
     */
    ClipDO selectClipByClipNo(@Param("clipNo") String clipNo);
}
