package com.deepway.adc.datamini.repository.tag;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.deepway.adc.datamini.dal.dataobject.tag.TagModifyRecordDO;
import com.deepway.adc.datamini.dal.mapper.tag.TagModifyRecordMapper;
import com.deepway.adc.datamini.enums.tag.TagModifyOperationTypeEnum;
import com.deepway.adc.datamini.enums.tag.TagModifyRecordStatusEnum;
import com.deepway.adc.framework.common.pojo.PageParam;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import com.deepway.adc.framework.mybatis.core.util.MyBatisUtils;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.util.List;

/**
 * 标签修改记录 Repository。
 */
@Repository
public class TagModifyRecordRepository {

    @Resource
    private TagModifyRecordMapper tagModifyRecordMapper;

    /** 批量写入修改记录，主键由序列回填。 */
    public void insertBatch(List<TagModifyRecordDO> tagModifyRecordList) {
        if (!tagModifyRecordList.isEmpty()) {
            tagModifyRecordMapper.insert(tagModifyRecordList);
        }
    }

    /** 按主键更新（在途记录区间合并场景）。 */
    public void updateById(TagModifyRecordDO tagModifyRecord) {
        tagModifyRecordMapper.updateById(tagModifyRecord);
    }

    /** 按主键查询（逻辑删自动过滤），供确认预读与批量失败明细回填。 */
    public TagModifyRecordDO selectById(Long id) {
        return tagModifyRecordMapper.selectById(id);
    }

    /**
     * 按主键加行锁重读（{@code SELECT ... FOR UPDATE}），供确认写回在咨询锁之后复查状态：
     * 并发重复确认时后者在此阻塞，待前者提交后读到 status=2 → 幂等拒绝。
     * 锁顺序与提交一致「咨询锁优先于记录行锁」，防死锁。
     */
    public TagModifyRecordDO selectByIdForUpdate(Long id) {
        LambdaQueryWrapper<TagModifyRecordDO> wrapper = new LambdaQueryWrapperX<TagModifyRecordDO>()
                .eq(TagModifyRecordDO::getId, id)
                .last("FOR UPDATE");
        return tagModifyRecordMapper.selectOne(wrapper);
    }

    /**
     * 按业务键查询全部待确认（在途）记录，供提交时的在途重叠判定。
     *
     * <p>targetId 判重口径：{@code null} 只匹配无目标行（NULL 或空串），
     * 非 {@code null} 精确等值——有目标与无目标是两类互不干扰的数据。</p>
     */
    public List<TagModifyRecordDO> selectInflightByBusinessKey(String clipNo, String tagCode,
                                                                 String tagValue, String targetId) {
        LambdaQueryWrapper<TagModifyRecordDO> tagModifyRecordQueryWrapper = new LambdaQueryWrapperX<TagModifyRecordDO>()
                .eq(TagModifyRecordDO::getClipNo, clipNo)
                .eq(TagModifyRecordDO::getTagCode, tagCode)
                .eq(TagModifyRecordDO::getRecordStatus, TagModifyRecordStatusEnum.SUBMITTED.getCode());
        if (tagValue == null) {
            tagModifyRecordQueryWrapper.isNull(TagModifyRecordDO::getTagValue);
        } else {
            tagModifyRecordQueryWrapper.eq(TagModifyRecordDO::getTagValue, tagValue);
        }
        if (targetId == null) {
            tagModifyRecordQueryWrapper.and(wrapper -> wrapper.isNull(TagModifyRecordDO::getTargetId)
                    .or().eq(TagModifyRecordDO::getTargetId, ""));
        } else {
            tagModifyRecordQueryWrapper.eq(TagModifyRecordDO::getTargetId, targetId);
        }
        return tagModifyRecordMapper.selectList(tagModifyRecordQueryWrapper);
    }

    /**
     * 按目标键查询在途（待确认）CREATE 记录，供「最新优先」裁决时查被覆盖对象。
     *
     * <p>不含 tag_value 过滤——改成不同值也算冲突，也要查出（决策 2）。</p>
     *
     * <p>targetId 判重口径：{@code null} 只匹配无目标行（NULL 或空串），
     * 非 {@code null} 精确等值——有目标与无目标是两类互不干扰的数据。</p>
     *
     * <p>⚠ 必须带 {@code operation_type = 1}：只裁决 CREATE 之间的冲突，
     * 若不带，CREATE 提交会误废弃同目标的在途 UPDATE/DELETE 记录，
     * 与「CREATE 与 UPDATE/DELETE 裁决互不互通」矛盾。</p>
     */
    public List<TagModifyRecordDO> selectInflightByTargetKey(String clipNo, String tagCode, String targetId) {
        LambdaQueryWrapper<TagModifyRecordDO> tagModifyRecordQueryWrapper = new LambdaQueryWrapperX<TagModifyRecordDO>()
                .eq(TagModifyRecordDO::getClipNo, clipNo)
                .eq(TagModifyRecordDO::getTagCode, tagCode)
                .eq(TagModifyRecordDO::getRecordStatus, TagModifyRecordStatusEnum.SUBMITTED.getCode())
                .eq(TagModifyRecordDO::getOperationType, TagModifyOperationTypeEnum.CREATE.getCode());
        if (targetId == null) {
            tagModifyRecordQueryWrapper.and(wrapper -> wrapper.isNull(TagModifyRecordDO::getTargetId)
                    .or().eq(TagModifyRecordDO::getTargetId, ""));
        } else {
            tagModifyRecordQueryWrapper.eq(TagModifyRecordDO::getTargetId, targetId);
        }
        return tagModifyRecordMapper.selectList(tagModifyRecordQueryWrapper);
    }

    /**
     * 按废弃键（clip + 标签 + target + 区间全等 + 旧值）查询在途的 UPDATE/DELETE 记录，
     * 供修改/删除的「最新优先」裁决（跨操作类型互废，只认提交先后；不同旧值互不干扰、可并存）。
     *
     * <p>targetId 判重口径：{@code null} 只匹配无目标行（NULL 或空串），
     * 非 {@code null} 精确等值——有目标与无目标是两类互不干扰的数据。</p>
     *
     * <p>⚠ 必须带 {@code operation_type IN (2, 3)}：只裁决 UPDATE/DELETE 之间的冲突，
     * 若不带，修改/删除提交会误废弃同目标的在途 CREATE，
     * 与「CREATE 与 UPDATE/DELETE 裁决互不互通」矛盾。</p>
     */
    public List<TagModifyRecordDO> selectInflightModifyDeleteBySupersedeKey(String clipNo, String tagCode,
                                                                              String targetId, Long startTime,
                                                                              Long endTime, String tagValueOld) {
        LambdaQueryWrapper<TagModifyRecordDO> tagModifyRecordQueryWrapper = new LambdaQueryWrapperX<TagModifyRecordDO>()
                .eq(TagModifyRecordDO::getClipNo, clipNo)
                .eq(TagModifyRecordDO::getTagCode, tagCode)
                .eq(TagModifyRecordDO::getRecordStatus, TagModifyRecordStatusEnum.SUBMITTED.getCode())
                .in(TagModifyRecordDO::getOperationType, TagModifyOperationTypeEnum.UPDATE.getCode(),
                        TagModifyOperationTypeEnum.DELETE.getCode())
                .eq(TagModifyRecordDO::getStartTime, startTime)
                .eq(TagModifyRecordDO::getEndTime, endTime)
                // 校验保证 UPDATE/DELETE 旧值非 null（valueless 归一为空串），直接等值匹配。
                .eq(TagModifyRecordDO::getTagValueOld, tagValueOld);
        if (targetId == null) {
            tagModifyRecordQueryWrapper.and(wrapper -> wrapper.isNull(TagModifyRecordDO::getTargetId)
                    .or().eq(TagModifyRecordDO::getTargetId, ""));
        } else {
            tagModifyRecordQueryWrapper.eq(TagModifyRecordDO::getTargetId, targetId);
        }
        return tagModifyRecordMapper.selectList(tagModifyRecordQueryWrapper);
    }

    /** 事务级咨询锁：同目标键的并发提交串行化（锁调用须与查写位于同一事务）。 */
    public void lockTargetKey(String key) {
        tagModifyRecordMapper.lockTargetKey(key);
    }

    /** 分页查询修改记录（按创建时间倒序），待确认列表与修改历史共用。 */
    public PageResult<TagModifyRecordDO> selectPage(String clipNo, Integer recordStatus,
                                                    Integer operationType, PageParam pageParam) {
        LambdaQueryWrapper<TagModifyRecordDO> tagModifyRecordQueryWrapper = new LambdaQueryWrapperX<TagModifyRecordDO>()
                .eq(TagModifyRecordDO::getClipNo, clipNo)
                .eqIfPresent(TagModifyRecordDO::getRecordStatus, recordStatus)
                .eqIfPresent(TagModifyRecordDO::getOperationType, operationType)
                .orderByDesc(TagModifyRecordDO::getCreateTime)
                .orderByDesc(TagModifyRecordDO::getId);
        Page<TagModifyRecordDO> tagModifyRecordPage = MyBatisUtils.buildPage(pageParam);
        tagModifyRecordMapper.selectPage(tagModifyRecordPage, tagModifyRecordQueryWrapper);
        return new PageResult<>(tagModifyRecordPage.getRecords(), tagModifyRecordPage.getTotal());
    }
}
