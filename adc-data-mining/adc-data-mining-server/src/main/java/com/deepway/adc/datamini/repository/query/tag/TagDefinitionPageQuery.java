package com.deepway.adc.datamini.repository.query.tag;

import com.deepway.adc.datamini.dal.dataobject.tag.TagDefinitionDO;
import com.deepway.adc.framework.common.pojo.PageParam;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * Repository 层当前发布标签分页查询条件。
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class TagDefinitionPageQuery extends PageParam {

    private String tagCategoryCode;
    private String tagDefinitionKeyword;
    private String tagValueType;
    private Integer tagDefinitionStatus;

    /** 标签分页条件：限定一个发布目录，关键字同时匹配编码和名称。 */
    public LambdaQueryWrapperX<TagDefinitionDO> toWrapper() {
        LambdaQueryWrapperX<TagDefinitionDO> tagDefinitionQueryWrapper = new LambdaQueryWrapperX<>();
        if (tagDefinitionKeyword != null && !tagDefinitionKeyword.isBlank()) {
            tagDefinitionQueryWrapper.and(tagDefinitionSearchWrapper -> tagDefinitionSearchWrapper
                    .like(TagDefinitionDO::getTagCode, tagDefinitionKeyword)
                    .or()
                    .like(TagDefinitionDO::getTagName, tagDefinitionKeyword));
        }
        tagDefinitionQueryWrapper.eq(TagDefinitionDO::getCategoryCode, tagCategoryCode);
        // 字符串条件保留 isBlank 判断：eqIfPresent 用 ObjectUtil.isNotEmpty，空白串会被当成有效值。
        tagDefinitionQueryWrapper.eq(tagValueType != null && !tagValueType.isBlank(), TagDefinitionDO::getValueType, tagValueType);
        tagDefinitionQueryWrapper.eqIfPresent(TagDefinitionDO::getStatus, tagDefinitionStatus);
        tagDefinitionQueryWrapper.orderByAsc(TagDefinitionDO::getId);
        return tagDefinitionQueryWrapper;
    }
}
