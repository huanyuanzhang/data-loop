package com.deepway.adc.data.management.repository.clip;

import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.deepway.adc.data.management.dal.dataobject.clip.ClipDO;
import com.deepway.adc.data.management.dal.mysql.clip.ClipMapper;
import com.deepway.adc.data.management.enums.clip.ClipProcessStatusEnum;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.util.List;

/**
 * CLIP 历史刷数取数 Repository。
 *
 * <p>只读 {@code dm_clip}，给帧索引刷数提供游标分页的待处理清单。分页用 id 游标（{@code id > lastId}）而不是
 * OFFSET：全量几万行时 OFFSET 越翻越慢，且刷数过程中并发写入会让 OFFSET 漏行或重行。</p>
 *
 * <p>跨租户扫描：{@code dm_clip} 的 DO 继承 TenantBaseDO，租户拦截器默认会把 SQL 收窄到当前租户，
 * 因此调用方必须包在 {@code TenantUtils.executeIgnore} 里，否则只能刷到一个租户的数据。</p>
 */
@Repository
public class ClipBackfillRepository {

    /** 游标首页的起始 id，比库里任何主键都小。 */
    private static final long FIRST_CURSOR_ID = 0L;
    /** 游标分页固定取第一页：真正的翻页由 id > lastId 完成，searchCount 关掉避免每批多一次 count。 */
    private static final long CURSOR_PAGE_NO = 1L;

    @Resource
    private ClipMapper clipMapper;

    /**
     * 按 id 游标取一批已标准化的 CLIP。
     *
     * @param lastId    上一批最后一条的 id，首页传 null
     * @param batchSize 单批条数
     * @return 只含 id / clipNo / clipPath / standardizationVersion / tenantId 五列的 DO 列表，按 id 升序
     */
    public List<ClipDO> selectStandardizedCursor(Long lastId, int batchSize) {
        LambdaQueryWrapperX<ClipDO> wrapper = new LambdaQueryWrapperX<>();
        wrapper.select(ClipDO::getId, ClipDO::getClipNo, ClipDO::getClipPath, ClipDO::getStandardizationVersion, ClipDO::getTenantId);
        wrapper.eq(ClipDO::getProcessStatus, ClipProcessStatusEnum.STANDARDIZED.getStatus());
        wrapper.gt(ClipDO::getId, lastId == null ? FIRST_CURSOR_ID : lastId);
        wrapper.orderByAsc(ClipDO::getId);
        return clipMapper.selectPage(new Page<>(CURSOR_PAGE_NO, batchSize, false), wrapper).getRecords();
    }

    /** 已标准化的 CLIP 总数，只用于接口回执告诉调用方这次要刷多少条。 */
    public long countStandardized() {
        LambdaQueryWrapperX<ClipDO> wrapper = new LambdaQueryWrapperX<>();
        wrapper.eq(ClipDO::getProcessStatus, ClipProcessStatusEnum.STANDARDIZED.getStatus());
        Long count = clipMapper.selectCount(wrapper);
        return count == null ? 0L : count;
    }
}
