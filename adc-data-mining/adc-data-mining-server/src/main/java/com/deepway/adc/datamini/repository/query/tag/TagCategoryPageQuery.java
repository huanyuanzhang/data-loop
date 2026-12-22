package com.deepway.adc.datamini.repository.query.tag;

import com.deepway.adc.datamini.dal.dataobject.tag.TagCategoryDO;
import com.deepway.adc.framework.common.pojo.PageParam;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * Repository 层当前发布标签目录分页查询条件。
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class TagCategoryPageQuery extends PageParam {

    /** 无关键字时，仅查询该父目录编码的直接子目录。 */
    private String parentTagCategoryCode;
    /** 有关键字时，全局匹配目录编码或名称。 */
    private String tagCategoryKeyword;

    /** 目录分页条件：无关键字按父目录取直接子级，有关键字改为全树匹配编码或名称。 */
    public LambdaQueryWrapperX<TagCategoryDO> toWrapper() {
        LambdaQueryWrapperX<TagCategoryDO> tagCategoryQueryWrapper = new LambdaQueryWrapperX<>();
        if (tagCategoryKeyword == null || tagCategoryKeyword.isBlank()) {
            tagCategoryQueryWrapper.eq(TagCategoryDO::getParentCategoryCode, parentTagCategoryCode);
        } else {
            tagCategoryQueryWrapper.and(tagCategorySearchWrapper -> tagCategorySearchWrapper
                    .like(TagCategoryDO::getCategoryCode, tagCategoryKeyword)
                    .or()
                    .like(TagCategoryDO::getCategoryName, tagCategoryKeyword));
        }
        // orderByAsc 未被 LambdaQueryWrapperX 覆写，链式写会退化成基类，这里逐句调用。
        tagCategoryQueryWrapper.orderByAsc(TagCategoryDO::getLevel);
        tagCategoryQueryWrapper.orderByAsc(TagCategoryDO::getSortOrder);
        tagCategoryQueryWrapper.orderByAsc(TagCategoryDO::getId);
        return tagCategoryQueryWrapper;
    }
}
