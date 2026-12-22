package com.deepway.adc.datamini.repository.query.tag;

import com.deepway.adc.datamini.dal.dataobject.tag.TagResultDO;
import com.deepway.adc.datamini.enums.tag.TagResultPageDirectionEnum;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * Repository 层标签结果游标翻页查询条件，避免 Service 直接依赖 MyBatis Wrapper。
 *
 * <p>只承载过滤条件与游标定位信息；排序方向、游标比较与 LIMIT 由 Repository 组装，
 * 这里不提供带 ORDER BY 的 Wrapper。</p>
 *
 * <p>过滤条件只有实体类型、实体 ID、结果来源和创建时间范围四项，全部精确匹配、不支持模糊查询。
 * 实体 ID 必须走等值：结果表索引以 entity_id 为前导列，LIKE '%值%' 会让前导列失效，
 * 两亿多行的分区退化成全表扫描。</p>
 */
@Data
public class TagResultQuery {

    private String entityType;
    private String entityId;
    private String resultSource;
    private LocalDateTime createTimeStart;
    private LocalDateTime createTimeEnd;

    /** 每页条数，Repository 据此多取一条判断是否还有下一页。 */
    private int pageSize = 10;
    /** 翻页方向，决定游标比较方向与排序方向。 */
    private TagResultPageDirectionEnum direction = TagResultPageDirectionEnum.NEXT;
    /** 游标定位：上一页边界行的创建时间与主键，首页为 null。 */
    private LocalDateTime cursorCreateTime;
    private Long cursorId;

    /** 游标翻页过滤条件，不含 ORDER BY 与游标比较，由 Repository 追加。 */
    public LambdaQueryWrapperX<TagResultDO> toFilterWrapper() {
        LambdaQueryWrapperX<TagResultDO> tagResultQueryWrapper = new LambdaQueryWrapperX<>();
        // TagResultDO.deleted 使用 @TableLogic，由 MyBatis-Plus 统一追加 deleted = 0。
        // 不在 Wrapper 中重复拼接，避免生成 deleted = ? AND (deleted = ? ...)。
        // 字符串等值条件保留 isBlank 判断：eqIfPresent 用 ObjectUtil.isNotEmpty，空白串会被当成有效值。
        tagResultQueryWrapper.eq(entityType != null && !entityType.isBlank(), TagResultDO::getEntityType, entityType);
        tagResultQueryWrapper.eq(entityId != null && !entityId.isBlank(), TagResultDO::getEntityId, entityId);
        tagResultQueryWrapper.eq(resultSource != null && !resultSource.isBlank(), TagResultDO::getResultSource, resultSource);
        // 创建时间条件直接作用于分区键，PostgreSQL 可以裁剪无关季度分区。
        tagResultQueryWrapper.geIfPresent(TagResultDO::getCreateTime, createTimeStart);
        tagResultQueryWrapper.leIfPresent(TagResultDO::getCreateTime, createTimeEnd);
        return tagResultQueryWrapper;
    }
}
