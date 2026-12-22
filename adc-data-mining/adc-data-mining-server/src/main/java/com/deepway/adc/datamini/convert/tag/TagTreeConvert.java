package com.deepway.adc.datamini.convert.tag;

import com.deepway.adc.framework.common.util.json.JsonUtils;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeCategoryRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeNodeRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeTagRespVO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagCategoryDO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagDefinitionDO;
import com.deepway.adc.datamini.service.dto.tag.TagCategoryDTO;
import com.deepway.adc.datamini.service.dto.tag.TagDefinitionDTO;
import com.deepway.adc.datamini.service.dto.tag.TagTreeDTO;

/**
 * 标签树业务对象与接口响应对象转换器。
 */
public final class TagTreeConvert {

    private TagTreeConvert() {
    }

    /** 将完整业务标签树转换为接口响应，隔离快照模型与接口模型。 */
    public static TagTreeRespVO toTagTreeRespVO(TagTreeDTO tagTree) {
        if (tagTree == null) {
            return null;
        }
        TagTreeRespVO tagTreeRespVO = new TagTreeRespVO();
        tagTreeRespVO.setVersionCode(tagTree.getVersionCode());
        tagTreeRespVO.setTotalCategories(tagTree.getTotalCategories());
        tagTreeRespVO.setTotalTags(tagTree.getTotalTags());
        tagTreeRespVO.setTree(tagTree.getTree().stream().map(TagTreeConvert::toTagTreeNodeRespVO).toList());
        return tagTreeRespVO;
    }

    /** 将目录业务对象转换为递归目录响应。 */
    public static TagTreeNodeRespVO toTagTreeNodeRespVO(TagCategoryDTO tagCategory) {
        TagTreeNodeRespVO tagTreeNodeRespVO = new TagTreeNodeRespVO();
        copyTagCategoryFields(tagCategory, tagTreeNodeRespVO);
        tagTreeNodeRespVO.setChildren(tagCategory.getChildren().stream()
                .map(TagTreeConvert::toTagTreeNodeRespVO).toList());
        tagTreeNodeRespVO.setTags(tagCategory.getTags().stream()
                .map(TagTreeConvert::toTagTreeTagRespVO).toList());
        return tagTreeNodeRespVO;
    }

    /** 将目录业务对象转换为分页目录摘要响应。 */
    public static TagTreeCategoryRespVO toTagTreeCategoryRespVO(
            TagCategoryDTO tagCategory, boolean hasChildTagCategory) {
        TagTreeCategoryRespVO tagTreeCategoryRespVO = new TagTreeCategoryRespVO();
        tagTreeCategoryRespVO.setParentCategoryCode(tagCategory.getParentCategoryCode());
        tagTreeCategoryRespVO.setCategoryCode(tagCategory.getCategoryCode());
        tagTreeCategoryRespVO.setCategoryName(tagCategory.getCategoryName());
        tagTreeCategoryRespVO.setLevel(tagCategory.getLevel());
        tagTreeCategoryRespVO.setCategoryPath(tagCategory.getCategoryPath());
        tagTreeCategoryRespVO.setSortOrder(tagCategory.getSortOrder());
        tagTreeCategoryRespVO.setDescription(tagCategory.getDescription());
        tagTreeCategoryRespVO.setStatus(tagCategory.getStatus());
        tagTreeCategoryRespVO.setCreator(tagCategory.getCreator());
        tagTreeCategoryRespVO.setCreateTime(tagCategory.getCreateTime());
        tagTreeCategoryRespVO.setUpdater(tagCategory.getUpdater());
        tagTreeCategoryRespVO.setUpdateTime(tagCategory.getUpdateTime());
        tagTreeCategoryRespVO.setHasChildren(hasChildTagCategory);
        return tagTreeCategoryRespVO;
    }

    /** 将当前发布目录数据对象转换为分页目录摘要响应。 */
    public static TagTreeCategoryRespVO toTagTreeCategoryRespVO(
            TagCategoryDO tagCategory, boolean hasChildTagCategory) {
        TagTreeCategoryRespVO tagTreeCategoryRespVO = new TagTreeCategoryRespVO();
        tagTreeCategoryRespVO.setParentCategoryCode(tagCategory.getParentCategoryCode());
        tagTreeCategoryRespVO.setCategoryCode(tagCategory.getCategoryCode());
        tagTreeCategoryRespVO.setCategoryName(tagCategory.getCategoryName());
        tagTreeCategoryRespVO.setLevel(tagCategory.getLevel());
        tagTreeCategoryRespVO.setCategoryPath(tagCategory.getCategoryPath());
        tagTreeCategoryRespVO.setSortOrder(tagCategory.getSortOrder());
        tagTreeCategoryRespVO.setDescription(tagCategory.getDescription());
        tagTreeCategoryRespVO.setStatus(tagCategory.getStatus());
        tagTreeCategoryRespVO.setCreator(tagCategory.getCreator());
        tagTreeCategoryRespVO.setCreateTime(tagCategory.getCreateTime());
        tagTreeCategoryRespVO.setUpdater(tagCategory.getUpdater());
        tagTreeCategoryRespVO.setUpdateTime(tagCategory.getUpdateTime());
        tagTreeCategoryRespVO.setHasChildren(hasChildTagCategory);
        return tagTreeCategoryRespVO;
    }

    /** 将标签定义业务对象转换为接口响应。 */
    public static TagTreeTagRespVO toTagTreeTagRespVO(TagDefinitionDTO tagDefinition) {
        if (tagDefinition == null) {
            return null;
        }
        TagTreeTagRespVO tagTreeTagRespVO = new TagTreeTagRespVO();
        tagTreeTagRespVO.setTagCode(tagDefinition.getTagCode());
        tagTreeTagRespVO.setTagName(tagDefinition.getTagName());
        tagTreeTagRespVO.setCategoryCode(tagDefinition.getCategoryCode());
        tagTreeTagRespVO.setTagPath(tagDefinition.getTagPath());
        tagTreeTagRespVO.setValueType(tagDefinition.getValueType());
        tagTreeTagRespVO.setValueConfig(tagDefinition.getValueConfig());
        tagTreeTagRespVO.setValueUnit(tagDefinition.getValueUnit());
        tagTreeTagRespVO.setDescription(tagDefinition.getDescription());
        tagTreeTagRespVO.setStatus(tagDefinition.getStatus());
        tagTreeTagRespVO.setCreator(tagDefinition.getCreator());
        tagTreeTagRespVO.setCreateTime(tagDefinition.getCreateTime());
        tagTreeTagRespVO.setUpdater(tagDefinition.getUpdater());
        tagTreeTagRespVO.setUpdateTime(tagDefinition.getUpdateTime());
        return tagTreeTagRespVO;
    }

    /** 将当前发布标签数据对象转换为标签响应。 */
    public static TagTreeTagRespVO toTagTreeTagRespVO(TagDefinitionDO tagDefinition) {
        TagTreeTagRespVO tagTreeTagRespVO = new TagTreeTagRespVO();
        tagTreeTagRespVO.setTagCode(tagDefinition.getTagCode());
        tagTreeTagRespVO.setTagName(tagDefinition.getTagName());
        tagTreeTagRespVO.setCategoryCode(tagDefinition.getCategoryCode());
        tagTreeTagRespVO.setTagPath(tagDefinition.getTagPath());
        tagTreeTagRespVO.setValueType(tagDefinition.getValueType());
        tagTreeTagRespVO.setValueConfig(tagDefinition.getValueConfig() == null
                || tagDefinition.getValueConfig().isBlank() ? null
                : JsonUtils.parseObject(tagDefinition.getValueConfig(), Object.class));
        tagTreeTagRespVO.setValueUnit(tagDefinition.getValueUnit());
        tagTreeTagRespVO.setDescription(tagDefinition.getDescription());
        tagTreeTagRespVO.setStatus(tagDefinition.getStatus());
        tagTreeTagRespVO.setCreator(tagDefinition.getCreator());
        tagTreeTagRespVO.setCreateTime(tagDefinition.getCreateTime());
        tagTreeTagRespVO.setUpdater(tagDefinition.getUpdater());
        tagTreeTagRespVO.setUpdateTime(tagDefinition.getUpdateTime());
        return tagTreeTagRespVO;
    }

    private static void copyTagCategoryFields(TagCategoryDTO tagCategory,
                                              TagTreeNodeRespVO tagTreeNodeRespVO) {
        tagTreeNodeRespVO.setParentCategoryCode(tagCategory.getParentCategoryCode());
        tagTreeNodeRespVO.setCategoryCode(tagCategory.getCategoryCode());
        tagTreeNodeRespVO.setCategoryName(tagCategory.getCategoryName());
        tagTreeNodeRespVO.setLevel(tagCategory.getLevel());
        tagTreeNodeRespVO.setCategoryPath(tagCategory.getCategoryPath());
        tagTreeNodeRespVO.setSortOrder(tagCategory.getSortOrder());
        tagTreeNodeRespVO.setDescription(tagCategory.getDescription());
        tagTreeNodeRespVO.setStatus(tagCategory.getStatus());
        tagTreeNodeRespVO.setCreator(tagCategory.getCreator());
        tagTreeNodeRespVO.setCreateTime(tagCategory.getCreateTime());
        tagTreeNodeRespVO.setUpdater(tagCategory.getUpdater());
        tagTreeNodeRespVO.setUpdateTime(tagCategory.getUpdateTime());
    }
}
