package com.deepway.adc.data.collection.repository.tagging;

import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagClipDO;
import com.deepway.adc.data.collection.dal.mapper.tagging.TagClipMapper;
import com.deepway.adc.data.collection.repository.query.tagging.TagClipBatchMatchQuery;
import com.deepway.adc.data.collection.repository.query.tagging.TagClipQuery;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import com.deepway.adc.framework.mybatis.core.util.MyBatisUtils;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Repository;

import java.util.List;

/**
 * CLIP 台账 Repository。
 */
@Repository
@Slf4j
public class TagClipRepository {

    @Resource
    private TagClipMapper tagClipMapper;

    public void insert(TagClipDO clip) {
        tagClipMapper.insert(clip);
    }

    public TagClipDO selectById(Long id) {
        return tagClipMapper.selectById(id);
    }

    /** 按 clip_id 唯一键查询，消费幂等与重匹配定位用。 */
    public TagClipDO selectByClipId(String clipId) {
        LambdaQueryWrapperX<TagClipDO> wrapper = new LambdaQueryWrapperX<>();
        wrapper.eq(TagClipDO::getClipId, clipId);
        return tagClipMapper.selectOne(wrapper);
    }

    public void update(TagClipDO clip) {
        tagClipMapper.updateById(clip);
    }

    /** 固定批量任务扫描上界，避免执行期间新增台账使任务无法结束。 */
    public Long selectMaxId() {
        LambdaQueryWrapperX<TagClipDO> wrapper = new LambdaQueryWrapperX<>();
        wrapper.select(TagClipDO::getId).orderByDesc(TagClipDO::getId);
        Page<TagClipDO> page = new Page<>(1, 1, false);
        tagClipMapper.selectPage(page, wrapper);
        return page.getRecords().isEmpty() ? null : page.getRecords().get(0).getId();
    }

    /** 主键游标分页，不做 COUNT、不加载消息体，不会因已处理记录状态变化而跳页。 */
    public List<TagClipDO> selectMatchBatch(TagClipBatchMatchQuery query, long lastId, long upperId, int batchSize) {
        LambdaQueryWrapperX<TagClipDO> wrapper = query.toWrapper();
        wrapper.gt(TagClipDO::getId, lastId).le(TagClipDO::getId, upperId).orderByAsc(TagClipDO::getId);
        wrapper.select(TagClipDO::getId, TagClipDO::getClipId, TagClipDO::getVehicleNo, TagClipDO::getBizDate, TagClipDO::getStartTime, TagClipDO::getEndTime, TagClipDO::getDurationMs);
        Page<TagClipDO> page = new Page<>(1, batchSize, false);
        return tagClipMapper.selectPage(page, wrapper).getRecords();
    }

    public PageResult<TagClipDO> selectPage(TagClipQuery query) {
        Page<TagClipDO> page = MyBatisUtils.buildPage(query);
        tagClipMapper.selectPage(page, query.toWrapper());
        return new PageResult<>(page.getRecords(), page.getTotal());
    }

    /** 台账页 statusCount：按同一组过滤条件统计某匹配状态的数量。 */
    public long countByMatchStatus(TagClipQuery query, Integer matchStatus) {
        LambdaQueryWrapperX<TagClipDO> wrapper = query.toCountWrapper();
        wrapper.eq(TagClipDO::getMatchStatus, matchStatus);
        return tagClipMapper.selectCount(wrapper);
    }
}
