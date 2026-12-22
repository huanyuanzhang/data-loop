package com.deepway.adc.datamini.repository.tag;

import com.deepway.adc.datamini.dal.dataobject.tag.TagResultDO;
import com.deepway.adc.datamini.dal.mapper.tag.TagResultMapper;
import com.deepway.adc.datamini.dal.mapper.tag.dto.CreateTimeWindow;
import com.deepway.adc.datamini.enums.tag.TagResultPageDirectionEnum;
import com.deepway.adc.datamini.enums.tag.TagResultStatusEnum;
import com.deepway.adc.datamini.repository.query.tag.TagResultQuery;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Repository;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.time.LocalDateTime;

/**
 * 实体标签结果 Repository，负责分页条件组装和结果持久化。
 */
@Repository
@Slf4j
public class TagResultRepository {

    private static final int RESULT_BATCH_SIZE = 500;

    @Resource
    private TagResultMapper tagResultMapper;

    /**
     * 游标（keyset）翻页：用上一页边界行的 {@code (create_time, id)} 直接在
     * {@code (entity_id, entity_type, tag_code, create_time DESC, id DESC)} 索引的尾部定位，
     * 彻底避免 OFFSET 逐行跳过，翻到任意深度都是 O(pageSize)。
     *
     * <p>索引尾部的 {@code (create_time DESC, id DESC)} 与这里的 ORDER BY 同序，只有当
     * entity_id 以等值条件出现时排序才能被索引吃掉；调用方不得把 entity_id 换成 LIKE。</p>
     *
     * <p>不查 COUNT、不返回总数：多取一条判断同方向是否还有下一页，上一页/下一页由前端按
     * {@code hasNext} 与游标驱动。下一页向更旧方向（{@code <} 游标、倒序）取；
     * 上一页向更新方向（{@code >} 游标、正序）取，取完在 Java 内反转回倒序，保证每页顺序一致。</p>
     */
    public TagResultPageSlice selectPage(TagResultQuery tagResultQuery) {
        int pageSize = tagResultQuery.getPageSize();
        boolean backward = tagResultQuery.getDirection() == TagResultPageDirectionEnum.PREV;
        boolean hasCursor = tagResultQuery.getCursorCreateTime() != null && tagResultQuery.getCursorId() != null;
        LambdaQueryWrapperX<TagResultDO> keysetWrapper = tagResultQuery.toFilterWrapper();
        if (hasCursor) {
            // 行值比较 (create_time, id) 与部分索引同序，PostgreSQL 可直接 seek 到游标位置。
            if (backward) {
                keysetWrapper.apply("(create_time, id) > ({0}, {1})", tagResultQuery.getCursorCreateTime(), tagResultQuery.getCursorId());
            } else {
                keysetWrapper.apply("(create_time, id) < ({0}, {1})", tagResultQuery.getCursorCreateTime(), tagResultQuery.getCursorId());
            }
        }
        if (backward) {
            keysetWrapper.orderByAsc(TagResultDO::getCreateTime);
            keysetWrapper.orderByAsc(TagResultDO::getId);
        } else {
            keysetWrapper.orderByDesc(TagResultDO::getCreateTime);
            keysetWrapper.orderByDesc(TagResultDO::getId);
        }
        // 直接拼 LIMIT 走 selectList，绕开 MyBatis-Plus 分页拦截器：省去 Page 对象分配与
        // JSqlParser 对 LIMIT 的二次解析。pageSize 已在入口 @Min(1) @Max(200) 校验，
        // pageSize + 1 是受控整数，不存在注入风险。多取的一条只用于探测同方向是否还有下一页。
        keysetWrapper.last("LIMIT " + (pageSize + 1));
        List<TagResultDO> records = new ArrayList<>(tagResultMapper.selectList(keysetWrapper));
        boolean overflow = records.size() > pageSize;
        if (overflow) {
            records.remove(records.size() - 1);
        }
        if (backward) {
            // 正序取回后反转，对外统一是创建时间倒序、ID 倒序。
            Collections.reverse(records);
        }
        // 向旧翻：溢出说明还有更旧的下一页；带游标说明是从上一页翻来的，存在上一页。
        // 向新翻：一定是从下一页翻回来的，存在下一页；溢出说明还有更新的上一页。
        boolean hasNext = backward || overflow;
        boolean hasPrev = backward ? overflow : hasCursor;
        log.debug("标签结果游标翻页查询完成：direction={}, pageSize={}, hasCursor={}, resultCount={}, hasNext={}, hasPrev={}",
                tagResultQuery.getDirection(), pageSize, hasCursor, records.size(), hasNext, hasPrev);
        return new TagResultPageSlice(records, hasNext, hasPrev);
    }

    public void insert(TagResultDO tagResult) {
        tagResultMapper.insert(tagResult);
    }

    /** 分批写入标签结果，减少单条 SQL 往返并控制 JDBC 参数规模。 */
    public void insertBatch(List<TagResultDO> tagResultList) {
        for (int startIndex = 0; startIndex < tagResultList.size(); startIndex += RESULT_BATCH_SIZE) {
            int endIndex = Math.min(startIndex + RESULT_BATCH_SIZE, tagResultList.size());
            tagResultMapper.insert(tagResultList.subList(startIndex, endIndex), RESULT_BATCH_SIZE);
        }
    }

    /** 新结果写入前物理删除业务身份和生效时间完全相同的旧结果；targetId 为空白时不作为身份维度。 */
    public int deleteByIdentity(String entityType, String entityId, String tagCode,
                                String source, String sourceId, String targetId, String tagValue,
                                Long startTime, Long endTime) {
        return tagResultMapper.deleteByIdentity(entityType, entityId, tagCode,
                source, sourceId, targetId, tagValue, startTime, endTime);
    }

    /** 分批物理删除业务身份和生效时间完全相同的旧结果。 */
    public int deleteByIdentityBatch(List<TagResultDO> tagResultList) {
        int deletedCount = 0;
        for (int startIndex = 0; startIndex < tagResultList.size(); startIndex += RESULT_BATCH_SIZE) {
            int endIndex = Math.min(startIndex + RESULT_BATCH_SIZE, tagResultList.size());
            deletedCount += tagResultMapper.deleteByIdentityBatch(tagResultList.subList(startIndex, endIndex));
        }
        return deletedCount;
    }

    /** 按实体类型 + 实体ID + 来源物理删除全部结果，供 CLIP 重匹配先删旧结果再写。 */
    public int deleteByEntity(String entityType, String entityId, String source) {
        return tagResultMapper.deleteByEntity(entityType, entityId, source);
    }

    /**
     * 确认写回删旧：按快照行的 (create_time, id) 精确物理删除，分批控制 OR 分支规模。
     * create_time 是分区键，逐分支等值约束触发分区裁剪，不限季度。
     */
    public int deleteByPrimaryKeys(List<TagResultDO> rows) {
        int deletedCount = 0;
        for (int startIndex = 0; startIndex < rows.size(); startIndex += RESULT_BATCH_SIZE) {
            int endIndex = Math.min(startIndex + RESULT_BATCH_SIZE, rows.size());
            deletedCount += tagResultMapper.deleteByPrimaryKeys(rows.subList(startIndex, endIndex));
        }
        return deletedCount;
    }

    /**
     * 确认写回定位原行：业务键 + 分区窗口内查有效行，区间全等由调用方 Java 侧归一比较。
     * tagValue 空白时不带值条件（valueless 删除）；targetId 为 null 只匹配无目标行（NULL 或空串）。
     */
    public List<TagResultDO> selectOriginalRowsForConfirm(String clipNo, String tagCode, String tagValue,
                                                          String targetId, List<CreateTimeWindow> timeWindows) {
        return tagResultMapper.selectOriginalRowsForConfirm(clipNo, tagCode, tagValue, targetId, timeWindows);
    }

    /**
     * 按业务键查询有效标签结果，供标签修改提交时「数据已经存在」查重。
     *
     * <p>不带 create_time 条件：结果表按 create_time 分区，此处全分区扫描，
     * 因业务键已充分收敛行数（单 clip 单标签单值单目标），量级可控。
     * 毫秒/纳秒混存的归一化比较由调用方在 Java 侧完成。</p>
     *
     * <p>targetId 判重口径：{@code null} 只匹配无目标行（NULL 或空串），
     * 非 {@code null} 精确等值——有目标与无目标是两类互不干扰的数据。</p>
     */
    public List<TagResultDO> selectByBusinessKeyForModifyCheck(String clipNo, String tagCode,
                                                                 String tagValue, String targetId) {
        LambdaQueryWrapperX<TagResultDO> wrapper = new LambdaQueryWrapperX<>();
        wrapper.eq(TagResultDO::getEntityId, clipNo)
                .eq(TagResultDO::getTagCode, tagCode)
                .eq(TagResultDO::getStatus, TagResultStatusEnum.VALID.getCode());
        if (tagValue == null) {
            wrapper.isNull(TagResultDO::getTagValue);
        } else {
            wrapper.eq(TagResultDO::getTagValue, tagValue);
        }
        if (targetId == null) {
            wrapper.and(w -> w.isNull(TagResultDO::getTargetId).or().eq(TagResultDO::getTargetId, ""));
        } else {
            wrapper.eq(TagResultDO::getTargetId, targetId);
        }
        return tagResultMapper.selectList(wrapper);
    }

    /** 按实体身份精确查询标签结果；create_time 是分区键，调用方必须传入有限范围触发分区裁剪；resultSources 非空时只返回这些结果来源的行。 */
    public List<TagResultDO> selectListByEntity(String entityType, String entityId, String source,
                                                List<String> resultSources,
                                                LocalDateTime createTimeStart, LocalDateTime createTimeEnd) {
        LambdaQueryWrapperX<TagResultDO> wrapper = new LambdaQueryWrapperX<>();
        wrapper.eq(TagResultDO::getEntityType, entityType)
                .eq(TagResultDO::getEntityId, entityId)
                .eq(source != null && !source.isBlank(), TagResultDO::getSource, source)
                .in(resultSources != null && !resultSources.isEmpty(), TagResultDO::getResultSource, resultSources)
                .ge(TagResultDO::getCreateTime, createTimeStart)
                .lt(TagResultDO::getCreateTime, createTimeEnd)
                .orderByAsc(TagResultDO::getStartTime)
                .orderByAsc(TagResultDO::getId);
        return tagResultMapper.selectList(wrapper);
    }
}
