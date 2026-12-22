package com.deepway.adc.datamini.repository;

import com.deepway.adc.datamini.dal.dataobject.ClipFrameDO;
import com.deepway.adc.datamini.dal.mapper.ClipFrameMapper;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.util.List;

/**
 * Clip 对齐帧 Repository（PostgreSQL {@code dm_clip_frame}）
 * <p>
 * 租户条件由框架拦截器统一追加，此处不手写 {@code tenant_id}。
 */
@Repository
public class ClipFrameRepository {

    @Resource
    private ClipFrameMapper clipFrameMapper;

    /** 按 clip_no 取对齐帧行，clip 无帧数据时为 {@code null}。 */
    public ClipFrameDO selectByClipNo(String clipNo) {
        return clipFrameMapper.selectByClipNo(clipNo);
    }

    /** 按 clip_no 集合批量取对齐帧行（详见 {@link ClipFrameMapper#selectByClipNos}）。 */
    public List<ClipFrameDO> selectByClipNos(List<String> clipNos) {
        return clipFrameMapper.selectByClipNos(clipNos);
    }

}
