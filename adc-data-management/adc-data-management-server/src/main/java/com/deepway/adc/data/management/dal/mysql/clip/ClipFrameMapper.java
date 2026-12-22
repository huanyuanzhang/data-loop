package com.deepway.adc.data.management.dal.mysql.clip;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.deepway.adc.data.management.dal.dataobject.clip.ClipFrameDO;
import org.apache.ibatis.annotations.Mapper;

/**
 * CLIP 对齐帧索引 Mapper。
 *
 * <p>只继承 {@link BaseMapper}，条件一律在 Repository 里用 Wrapper 组装，不在 Mapper 上写 default 方法与注解 SQL。</p>
 */
@Mapper
public interface ClipFrameMapper extends BaseMapper<ClipFrameDO> {
}
