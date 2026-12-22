package com.deepway.adc.datamini.convert.tag;

import com.deepway.adc.framework.common.util.json.JsonUtils;
import com.deepway.adc.datamini.service.dto.tag.TagCategoryDTO;
import com.deepway.adc.datamini.service.dto.tag.TagTreeDTO;
import com.deepway.adc.datamini.service.dto.tag.TagDefinitionDTO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagCategoryDO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagDefinitionDO;
import com.deepway.adc.datamini.enums.tag.TagEnableStatusEnum;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * 标签目录、标签定义与版本树快照之间的组装工具。
 */
public final class TagTreeAssembler {

    private TagTreeAssembler() {
    }

    /**
     * 将当前发布表中的平面目录和标签定义组装为树。
     */
    public static TagTreeDTO build(String tagTreeVersionCode, List<TagCategoryDO> tagCategoryList,
                                      List<TagDefinitionDO> tagDefinitionList) {
        TagTreeDTO tagTree = empty();
        tagTree.setVersionCode(tagTreeVersionCode);
        Map<String, TagCategoryDTO> tagTreeNodeCodeMap = new HashMap<>();
        for (TagCategoryDO tagCategory : tagCategoryList) {
            TagCategoryDTO tagTreeNode = new TagCategoryDTO();
            tagTreeNode.setParentCategoryCode(tagCategory.getParentCategoryCode());
            tagTreeNode.setCategoryCode(tagCategory.getCategoryCode());
            tagTreeNode.setCategoryName(tagCategory.getCategoryName());
            tagTreeNode.setLevel(tagCategory.getLevel());
            tagTreeNode.setCategoryPath(tagCategory.getCategoryPath());
            tagTreeNode.setSortOrder(tagCategory.getSortOrder());
            tagTreeNode.setDescription(tagCategory.getDescription());
            tagTreeNode.setStatus(tagCategory.getStatus());
            tagTreeNode.setCreator(tagCategory.getCreator());
            tagTreeNode.setCreateTime(tagCategory.getCreateTime());
            tagTreeNode.setUpdater(tagCategory.getUpdater());
            tagTreeNode.setUpdateTime(tagCategory.getUpdateTime());
            tagTreeNode.setChildren(new ArrayList<>());
            tagTreeNode.setTags(new ArrayList<>());
            tagTreeNodeCodeMap.put(tagTreeNode.getCategoryCode(), tagTreeNode);
        }
        List<TagCategoryDTO> rootTagTreeNodeList = new ArrayList<>();
        for (TagCategoryDTO tagTreeNode : tagTreeNodeCodeMap.values()) {
            TagCategoryDTO parentTagTreeNode = tagTreeNodeCodeMap.get(
                    tagTreeNode.getParentCategoryCode());
            if (parentTagTreeNode == null) {
                rootTagTreeNodeList.add(tagTreeNode);
            } else {
                parentTagTreeNode.getChildren().add(tagTreeNode);
            }
        }
        for (TagDefinitionDO tagDefinition : tagDefinitionList) {
            TagCategoryDTO tagCategoryNode = tagTreeNodeCodeMap.get(tagDefinition.getCategoryCode());
            if (tagCategoryNode != null) {
                tagCategoryNode.getTags().add(convertToTagTreeTag(tagDefinition));
            }
        }
        sortTagTreeNodeList(rootTagTreeNodeList);
        tagTree.setTree(rootTagTreeNodeList);
        refreshTotals(tagTree);
        return tagTree;
    }

    /**
     * 创建集合已初始化的空标签树。
     */
    public static TagTreeDTO empty() {
        TagTreeDTO tagTree = new TagTreeDTO();
        tagTree.setTree(new ArrayList<>());
        tagTree.setTotalCategories(0);
        tagTree.setTotalTags(0);
        return tagTree;
    }

    /**
     * 解析版本基线 JSON，并补齐旧快照中可能缺失的集合字段。
     */
    public static TagTreeDTO parse(String tagTreeSnapshotData) {
        TagTreeDTO tagTree = JsonUtils.parseObject(tagTreeSnapshotData, TagTreeDTO.class);
        initializeTagTreeCollections(tagTree);
        validateSnapshot(tagTree);
        return tagTree;
    }

    /**
     * 序列化前统一刷新目录和标签总数，保证快照统计与结构一致。
     */
    public static String toJson(TagTreeDTO tagTree) {
        refreshTotals(tagTree);
        return JsonUtils.toJsonString(tagTree);
    }

    /**
     * 通过 JSON 创建深拷贝，隔离草稿编辑对象和共享缓存对象。
     */
    public static TagTreeDTO deepCopy(TagTreeDTO tagTree) {
        return parse(toJson(tagTree));
    }

    /**
     * 创建仅包含可用目录和标签的上线树副本。
     *
     * <p>停用目录会连同全部后代一起移除；停用标签只从所属启用目录中移除。</p>
     */
    public static TagTreeDTO filterEnabled(TagTreeDTO sourceTagTree) {
        TagTreeDTO enabledTagTree = empty();
        enabledTagTree.setVersionCode(sourceTagTree.getVersionCode());
        for (TagCategoryDTO rootTagTreeNode : sourceTagTree.getTree()) {
            TagCategoryDTO enabledRootTagTreeNode = copyEnabledNode(rootTagTreeNode);
            if (enabledRootTagTreeNode != null) {
                enabledTagTree.getTree().add(enabledRootTagTreeNode);
            }
        }
        refreshTotals(enabledTagTree);
        return enabledTagTree;
    }

    /**
     * 使用扁平目录和标签重建完整树，供草稿净变更在缓存失效后重新物化。
     */
    public static TagTreeDTO rebuild(String tagTreeVersionCode, List<TagCategoryDTO> flatTagTreeNodeList,
                                        List<TagDefinitionDTO> flatTagTreeTagList) {
        TagTreeDTO tagTree = empty();
        tagTree.setVersionCode(tagTreeVersionCode);
        Map<String, TagCategoryDTO> tagTreeNodeByCodeMap = new HashMap<>();
        for (TagCategoryDTO flatTagTreeNode : flatTagTreeNodeList) {
            TagCategoryDTO tagTreeNode = copyNodeWithoutDescendants(flatTagTreeNode);
            tagTreeNodeByCodeMap.put(tagTreeNode.getCategoryCode(), tagTreeNode);
        }
        List<TagCategoryDTO> rootTagTreeNodeList = new ArrayList<>();
        for (TagCategoryDTO tagTreeNode : tagTreeNodeByCodeMap.values()) {
            TagCategoryDTO parentTagTreeNode = tagTreeNodeByCodeMap.get(
                    tagTreeNode.getParentCategoryCode());
            if (parentTagTreeNode == null) {
                rootTagTreeNodeList.add(tagTreeNode);
            } else {
                parentTagTreeNode.getChildren().add(tagTreeNode);
            }
        }
        for (TagDefinitionDTO flatTagTreeTag : flatTagTreeTagList) {
            TagCategoryDTO tagTreeNode = tagTreeNodeByCodeMap.get(flatTagTreeTag.getCategoryCode());
            if (tagTreeNode != null) {
                tagTreeNode.getTags().add(copyTag(flatTagTreeTag));
            }
        }
        tagTree.setTree(rootTagTreeNodeList);
        normalize(tagTree);
        return tagTree;
    }

    /**
     * 复制目录自身字段，不携带子目录和标签集合。
     */
    public static TagCategoryDTO copyNodeWithoutDescendants(TagCategoryDTO sourceTagTreeNode) {
        TagCategoryDTO targetTagTreeNode = new TagCategoryDTO();
        targetTagTreeNode.setParentCategoryCode(sourceTagTreeNode.getParentCategoryCode());
        targetTagTreeNode.setCategoryCode(sourceTagTreeNode.getCategoryCode());
        targetTagTreeNode.setCategoryName(sourceTagTreeNode.getCategoryName());
        targetTagTreeNode.setLevel(sourceTagTreeNode.getLevel());
        targetTagTreeNode.setCategoryPath(sourceTagTreeNode.getCategoryPath());
        targetTagTreeNode.setSortOrder(sourceTagTreeNode.getSortOrder());
        targetTagTreeNode.setDescription(sourceTagTreeNode.getDescription());
        targetTagTreeNode.setStatus(sourceTagTreeNode.getStatus());
        targetTagTreeNode.setCreator(sourceTagTreeNode.getCreator());
        targetTagTreeNode.setCreateTime(sourceTagTreeNode.getCreateTime());
        targetTagTreeNode.setUpdater(sourceTagTreeNode.getUpdater());
        targetTagTreeNode.setUpdateTime(sourceTagTreeNode.getUpdateTime());
        targetTagTreeNode.setChildren(new ArrayList<>());
        targetTagTreeNode.setTags(new ArrayList<>());
        return targetTagTreeNode;
    }

    /**
     * 复制标签字段，避免缓存对象被业务编辑流程直接修改。
     */
    public static TagDefinitionDTO copyTag(TagDefinitionDTO sourceTagTreeTag) {
        TagDefinitionDTO targetTagTreeTag = new TagDefinitionDTO();
        targetTagTreeTag.setTagCode(sourceTagTreeTag.getTagCode());
        targetTagTreeTag.setTagName(sourceTagTreeTag.getTagName());
        targetTagTreeTag.setCategoryCode(sourceTagTreeTag.getCategoryCode());
        targetTagTreeTag.setTagPath(sourceTagTreeTag.getTagPath());
        targetTagTreeTag.setValueType(sourceTagTreeTag.getValueType());
        targetTagTreeTag.setValueConfig(sourceTagTreeTag.getValueConfig());
        targetTagTreeTag.setValueUnit(sourceTagTreeTag.getValueUnit());
        targetTagTreeTag.setDescription(sourceTagTreeTag.getDescription());
        targetTagTreeTag.setStatus(sourceTagTreeTag.getStatus());
        targetTagTreeTag.setCreator(sourceTagTreeTag.getCreator());
        targetTagTreeTag.setCreateTime(sourceTagTreeTag.getCreateTime());
        targetTagTreeTag.setUpdater(sourceTagTreeTag.getUpdater());
        targetTagTreeTag.setUpdateTime(sourceTagTreeTag.getUpdateTime());
        return targetTagTreeTag;
    }

    /**
     * 递归复制启用目录；父目录停用时不再处理其后代，保证返回节点均可用于打标。
     */
    private static TagCategoryDTO copyEnabledNode(TagCategoryDTO sourceTagTreeNode) {
        if (!TagEnableStatusEnum.ENABLED.getCode().equals(sourceTagTreeNode.getStatus())) {
            return null;
        }
        TagCategoryDTO enabledTagTreeNode = copyNodeWithoutDescendants(sourceTagTreeNode);
        for (TagCategoryDTO childTagTreeNode : sourceTagTreeNode.getChildren()) {
            TagCategoryDTO enabledChildTagTreeNode = copyEnabledNode(childTagTreeNode);
            if (enabledChildTagTreeNode != null) {
                enabledTagTreeNode.getChildren().add(enabledChildTagTreeNode);
            }
        }
        sourceTagTreeNode.getTags().stream()
                .filter(tagTreeTag -> TagEnableStatusEnum.ENABLED.getCode().equals(tagTreeTag.getStatus()))
                .map(TagTreeAssembler::copyTag)
                .forEach(enabledTagTreeNode.getTags()::add);
        return enabledTagTreeNode;
    }

    /**
     * 将树形目录按深度优先顺序展开，供唯一性校验、查找和差异计算使用。
     */
    public static List<TagCategoryDTO> flattenNodes(TagTreeDTO tagTree) {
        List<TagCategoryDTO> tagTreeNodeList = new ArrayList<>();
        for (TagCategoryDTO rootTagTreeNode : tagTree.getTree()) {
            flattenTagTreeNode(rootTagTreeNode, tagTreeNodeList);
        }
        return tagTreeNodeList;
    }

    /**
     * 展开树中所有标签，标签本身仍保留所属目录业务编码。
     */
    public static List<TagDefinitionDTO> flattenTags(TagTreeDTO tagTree) {
        List<TagDefinitionDTO> tagTreeTagList = new ArrayList<>();
        for (TagCategoryDTO tagTreeNode : flattenNodes(tagTree)) {
            tagTreeTagList.addAll(tagTreeNode.getTags());
        }
        return tagTreeTagList;
    }

    /** 按跨版本稳定的目录业务编码查找目录。 */
    public static TagCategoryDTO findNodeByCode(TagTreeDTO tagTree, String tagCategoryCode) {
        return flattenNodes(tagTree).stream()
                .filter(tagTreeNode -> tagTreeNode.getCategoryCode().equals(tagCategoryCode))
                .findFirst().orElse(null);
    }

    /** 按跨版本稳定的标签业务编码查找标签。 */
    public static TagDefinitionDTO findTagByCode(TagTreeDTO tagTree, String tagDefinitionCode) {
        return flattenTags(tagTree).stream()
                .filter(tagTreeTag -> tagTreeTag.getTagCode().equals(tagDefinitionCode))
                .findFirst().orElse(null);
    }

    /**
     * 统一修正父节点、层级、路径、排序和统计值。
     */
    public static void normalize(TagTreeDTO tagTree) {
        initializeTagTreeCollections(tagTree);
        for (TagCategoryDTO rootTagTreeNode : tagTree.getTree()) {
            normalizeTagTreeNode(rootTagTreeNode, null, 1);
        }
        sortTagTreeNodeList(tagTree.getTree());
        refreshTotals(tagTree);
    }

    /**
     * 根据当前结构重新统计目录数和标签数，禁止信任请求中的统计字段。
     */
    public static void refreshTotals(TagTreeDTO tagTree) {
        initializeTagTreeCollections(tagTree);
        tagTree.setTotalCategories(flattenNodes(tagTree).size());
        tagTree.setTotalTags(flattenTags(tagTree).size());
    }

    private static TagDefinitionDTO convertToTagTreeTag(TagDefinitionDO tagDefinition) {
        TagDefinitionDTO tagTreeTag = new TagDefinitionDTO();
        tagTreeTag.setTagCode(tagDefinition.getTagCode());
        tagTreeTag.setTagName(tagDefinition.getTagName());
        tagTreeTag.setCategoryCode(tagDefinition.getCategoryCode());
        tagTreeTag.setTagPath(tagDefinition.getTagPath());
        tagTreeTag.setValueType(tagDefinition.getValueType());
        tagTreeTag.setValueConfig(parseTagValueConfig(tagDefinition.getValueConfig()));
        tagTreeTag.setValueUnit(tagDefinition.getValueUnit());
        tagTreeTag.setDescription(tagDefinition.getDescription());
        tagTreeTag.setStatus(tagDefinition.getStatus());
        tagTreeTag.setCreator(tagDefinition.getCreator());
        tagTreeTag.setCreateTime(tagDefinition.getCreateTime());
        tagTreeTag.setUpdater(tagDefinition.getUpdater());
        tagTreeTag.setUpdateTime(tagDefinition.getUpdateTime());
        return tagTreeTag;
    }

    private static Object parseTagValueConfig(String tagValueConfig) {
        if (tagValueConfig == null || tagValueConfig.isBlank()) {
            return null;
        }
        return JsonUtils.parseObject(tagValueConfig, Object.class);
    }

    private static void flattenTagTreeNode(TagCategoryDTO tagTreeNode,
                                           List<TagCategoryDTO> tagTreeNodeList) {
        tagTreeNodeList.add(tagTreeNode);
        for (TagCategoryDTO childTagTreeNode : tagTreeNode.getChildren()) {
            flattenTagTreeNode(childTagTreeNode, tagTreeNodeList);
        }
    }

    private static void normalizeTagTreeNode(TagCategoryDTO tagTreeNode,
                                             TagCategoryDTO parentTagTreeNode, int tagCategoryLevel) {
        tagTreeNode.setParentCategoryCode(parentTagTreeNode == null
                ? TagCategoryDO.ROOT_PARENT_CATEGORY_CODE : parentTagTreeNode.getCategoryCode());
        tagTreeNode.setLevel(tagCategoryLevel);
        // 路径完整保留业务编码，保证快照、发布表和接口返回值使用同一种表达。
        if (parentTagTreeNode == null) {
            tagTreeNode.setCategoryPath(tagTreeNode.getCategoryCode());
        } else {
            tagTreeNode.setCategoryPath(parentTagTreeNode.getCategoryPath()
                    + "." + tagTreeNode.getCategoryCode());
        }
        for (TagDefinitionDTO tagTreeTag : tagTreeNode.getTags()) {
            tagTreeTag.setCategoryCode(tagTreeNode.getCategoryCode());
            tagTreeTag.setTagPath(tagTreeNode.getCategoryPath() + "." + tagTreeTag.getTagCode());
        }
        for (TagCategoryDTO childTagTreeNode : tagTreeNode.getChildren()) {
            normalizeTagTreeNode(childTagTreeNode, tagTreeNode, tagCategoryLevel + 1);
        }
    }

    private static void sortTagTreeNodeList(List<TagCategoryDTO> tagTreeNodeList) {
        tagTreeNodeList.sort(Comparator.comparing(TagCategoryDTO::getSortOrder,
                Comparator.nullsLast(Integer::compareTo)).thenComparing(TagCategoryDTO::getCategoryCode));
        for (TagCategoryDTO tagTreeNode : tagTreeNodeList) {
            sortTagTreeNodeList(tagTreeNode.getChildren());
            tagTreeNode.getTags().sort(Comparator.comparing(TagDefinitionDTO::getTagCode));
        }
    }

    private static void initializeTagTreeCollections(TagTreeDTO tagTree) {
        if (tagTree == null) {
            return;
        }
        if (tagTree.getTree() == null) {
            tagTree.setTree(new ArrayList<>());
        }
        for (TagCategoryDTO tagTreeNode : tagTree.getTree()) {
            initializeTagTreeNodeCollections(tagTreeNode);
        }
    }

    private static void initializeTagTreeNodeCollections(TagCategoryDTO tagTreeNode) {
        if (tagTreeNode == null) {
            return;
        }
        if (tagTreeNode.getChildren() == null) {
            tagTreeNode.setChildren(new ArrayList<>());
        }
        if (tagTreeNode.getTags() == null) {
            tagTreeNode.setTags(new ArrayList<>());
        }
        for (TagCategoryDTO childTagTreeNode : tagTreeNode.getChildren()) {
            initializeTagTreeNodeCollections(childTagTreeNode);
        }
    }

    /**
     * 校验快照中参与树结构和差异计算的关键字段，避免脏 JSON 在后续 Map 收集阶段表现为 NPE。
     */
    private static void validateSnapshot(TagTreeDTO tagTree) {
        if (tagTree == null || tagTree.getTree() == null) {
            throw new IllegalArgumentException("标签树快照不能为空");
        }
        for (TagCategoryDTO rootTagTreeNode : tagTree.getTree()) {
            validateTagTreeNode(rootTagTreeNode);
        }
    }

    private static void validateTagTreeNode(TagCategoryDTO tagTreeNode) {
        if (tagTreeNode == null || tagTreeNode.getParentCategoryCode() == null
                || tagTreeNode.getCategoryCode() == null || tagTreeNode.getCategoryCode().isBlank()
                || tagTreeNode.getChildren() == null || tagTreeNode.getTags() == null) {
            throw new IllegalArgumentException("标签树目录快照字段不完整");
        }
        for (TagDefinitionDTO tagTreeTag : tagTreeNode.getTags()) {
            if (tagTreeTag == null || tagTreeTag.getTagCode() == null || tagTreeTag.getTagCode().isBlank()
                    || tagTreeTag.getCategoryCode() == null || tagTreeTag.getCategoryCode().isBlank()) {
                throw new IllegalArgumentException("标签树标签快照字段不完整");
            }
        }
        for (TagCategoryDTO childTagTreeNode : tagTreeNode.getChildren()) {
            validateTagTreeNode(childTagTreeNode);
        }
    }
}
