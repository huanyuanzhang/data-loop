package com.deepway.adc.data.management.repository.clip;

import com.deepway.adc.data.management.dal.dataobject.clip.ClipFrameDO;
import com.deepway.adc.data.management.dal.mysql.clip.ClipFrameMapper;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

/**
 * CLIP 对齐帧索引 Repository。
 *
 * <p>{@code dm_clip_frame} 的 DO 继承 TenantBaseDO，租户拦截器会在每条 SQL 上自动带 tenant_id，
 * 因此这里的方法都必须在已设好 {@code TenantContextHolder} 的线程里调用。</p>
 */
@Repository
public class ClipFrameRepository {

    @Resource
    private ClipFrameMapper clipFrameMapper;

    public void insert(ClipFrameDO clipFrame) {
        clipFrameMapper.insert(clipFrame);
    }

    /** 更新必须传 new 出来、只带 id 与变更列的 DO；把库里捞出的旧行原样传会让审计填充跳过 updater/update_time。 */
    public void updateById(ClipFrameDO clipFrame) {
        clipFrameMapper.updateById(clipFrame);
    }

    /** 按当前租户下的 clip_no 唯一键查询，覆盖写入前定位既有行。 */
    public ClipFrameDO selectByClipNo(String clipNo) {
        LambdaQueryWrapperX<ClipFrameDO> wrapper = new LambdaQueryWrapperX<>();
        wrapper.eq(ClipFrameDO::getClipNo, clipNo);
        return clipFrameMapper.selectOne(wrapper);
    }
}
