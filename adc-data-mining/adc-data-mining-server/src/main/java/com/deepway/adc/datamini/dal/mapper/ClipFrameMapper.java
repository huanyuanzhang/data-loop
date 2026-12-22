package com.deepway.adc.datamini.dal.mapper;

import com.deepway.adc.datamini.dal.dataobject.ClipFrameDO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

/**
 * Clip 对齐帧 Mapper（PostgreSQL {@code dm_clip_frame}）
 */
@Mapper
public interface ClipFrameMapper {

    /**
     * 按 clip_no 查询对齐帧行（只取 clip_no / frame_ids 两列）
     *
     * @param clipNo Clip 业务编号
     * @return 对齐帧行；clip 无帧数据（缺行或已逻辑删除）时为 {@code null}
     */
    ClipFrameDO selectByClipNo(@Param("clipNo") String clipNo);

    /**
     * 按 clip_no 集合批量查询对齐帧行（只取 clip_no / frame_ids 两列）。
     * 缺行或已逻辑删除的 clip 不出现在结果中，由调用方按缺失处理。
     *
     * @param clipNos Clip 业务编号集合（调用方已去重，≤50 个）
     * @return 对齐帧行列表（clipNo / frameIds）
     */
    List<ClipFrameDO> selectByClipNos(@Param("clipNos") List<String> clipNos);
}
