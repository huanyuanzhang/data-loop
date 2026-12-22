package com.deepway.adc.datamini.service.impl;

import com.deepway.adc.datamini.service.TagTreeService;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeCurrentChangeRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeNodeListRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeNodeQueryReqVO;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeTagPageReqVO;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeTagRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeTagValueProgressRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeNodeRespVO;
import com.deepway.adc.datamini.convert.tag.TagTreeAssembler;
import com.deepway.adc.datamini.convert.tag.TagTreeConvert;
import com.deepway.adc.datamini.dal.dataobject.tag.TagCategoryDO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagDefinitionDO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagTreeVersionDO;
import com.deepway.adc.datamini.dal.mapper.selectdb.TagProgressMapper;
import com.deepway.adc.datamini.dal.mapper.selectdb.dto.TagProgressRow;
import com.deepway.adc.datamini.repository.tag.TagCategoryRepository;
import com.deepway.adc.datamini.repository.tag.TagDefinitionRepository;
import com.deepway.adc.datamini.repository.tag.TagTreeVersionRepository;
import com.deepway.adc.datamini.repository.query.tag.TagCategoryPageQuery;
import com.deepway.adc.datamini.repository.query.tag.TagDefinitionPageQuery;
import com.deepway.adc.datamini.enums.tag.TagEnableStatusEnum;
import com.deepway.adc.datamini.enums.tag.TagTreeScopeEnum;
import com.deepway.adc.datamini.enums.tag.TagTreeVersionStatusEnum;
import com.deepway.adc.datamini.service.dto.tag.TagCategoryDTO;
import com.deepway.adc.datamini.service.dto.tag.TagDefinitionDTO;
import com.deepway.adc.datamini.service.dto.tag.TagTreeDTO;
import com.deepway.adc.datamini.service.support.TagDraftManager;
import com.deepway.adc.datamini.service.support.TagTreeSnapshotIndex;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.validation.annotation.Validated;

import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.atomic.AtomicReference;

import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_TREE_QUERY_SCOPE_INVALID;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_VERSION_NOT_EXISTS;

/**
 * 标签树分层查询 Service 实现。
 */
@Service
@Validated
@Slf4j
public class TagTreeServiceImpl implements TagTreeService {

    @Resource
    private TagDraftManager tagDraftManager;
    @Resource
    private TagTreeVersionRepository tagTreeVersionRepository;
    @Resource
    private TagCategoryRepository tagCategoryRepository;
    @Resource
    private TagDefinitionRepository tagDefinitionRepository;
    @Resource
    private TagProgressMapper tagProgressMapper;

    private final AtomicReference<PublishedTagTreeCache> publishedTagTreeCacheRef = new AtomicReference<>();

    /**
     * 返回当前上线版本的可用树，停用目录、其后代以及停用标签均不对外暴露。
     *
     * <p>结果按上线版本缓存，命中时直接返回共享只读对象，调用方不得修改；
     * 版本发布或草稿更新会改变 updateTime，缓存随之自然失效。</p>
     */
    @Override
    public TagTreeRespVO getPublishedTagTree() {
        TagTreeVersionDO activeTagTreeVersion = tagDraftManager.getActiveVersionMetadata();
        if (activeTagTreeVersion == null) {
            return buildPublishedTagTree(null);
        }
        String publishedTagTreeCacheKey = activeTagTreeVersion.getId() + ":" + Objects.toString(activeTagTreeVersion.getUpdateTime(), "0");
        PublishedTagTreeCache cachedPublishedTagTree = publishedTagTreeCacheRef.get();
        if (cachedPublishedTagTree != null && cachedPublishedTagTree.cacheKey().equals(publishedTagTreeCacheKey)) {
            return cachedPublishedTagTree.tagTreeRespVO();
        }
        TagTreeRespVO tagTreeRespVO = buildPublishedTagTree(activeTagTreeVersion);
        publishedTagTreeCacheRef.set(new PublishedTagTreeCache(publishedTagTreeCacheKey, tagTreeRespVO));
        return tagTreeRespVO;
    }

    /**
     * 现算一份全新的上线树响应，不读也不写缓存。
     *
     * <p>缓存里那份是共享只读对象，任何需要往树上写字段的调用方（如打标进度）必须走这里取独立副本，
     * 否则会污染缓存、让 {@link #getPublishedTagTree()} 也返回被改过的树。</p>
     */
    private TagTreeRespVO buildPublishedTagTree(TagTreeVersionDO activeTagTreeVersion) {
        TagTreeDTO publishedTagTree = activeTagTreeVersion == null ? tagDraftManager.getActiveTree() : tagDraftManager.getPublishedTree();
        return TagTreeConvert.toTagTreeRespVO(TagTreeAssembler.filterEnabled(publishedTagTree));
    }

    @Override
    public TagTreeRespVO getPublishedTagTreeWithProgress() {
        TagTreeRespVO tree = buildPublishedTagTree(tagDraftManager.getActiveVersionMetadata());
        Map<String, TagProgressRow> progressByKey = new HashMap<>();
        for (TagProgressRow row : tagProgressMapper.selectLatestTagProgress()) {
            progressByKey.put(progressKey(row.getTagCode(), row.getTagValue()), row);
        }
        if (tree != null && tree.getTree() != null) {
            applyProgress(tree.getTree(), progressByKey);
        }
        return tree;
    }

    /**
     * 一把返回当前变更版本全量树，草稿视图不再逐层递归目录和标签分页接口。
     *
     * <p>无变更版本时以上线树为基线现算虚拟草稿，与写路径自动建草稿同基线；待审核版本只读。</p>
     */
    @Override
    public TagTreeCurrentChangeRespVO getCurrentChangeTagTree() {
        TagTreeVersionDO tagTreeVersion = tagDraftManager.getCurrentChangeVersion();
        TagTreeDTO tagTree = tagTreeVersion == null
                ? tagDraftManager.getDraftSeedTree() : tagDraftManager.parseSnapshot(tagTreeVersion);
        TagTreeAssembler.refreshTotals(tagTree);
        TagTreeRespVO tagTreeRespVO = TagTreeConvert.toTagTreeRespVO(tagTree);
        TagTreeCurrentChangeRespVO tagTreeCurrentChangeRespVO = new TagTreeCurrentChangeRespVO();
        tagTreeCurrentChangeRespVO.setVersionCode(tagTreeVersion == null ? "" : tagTreeVersion.getVersionCode());
        tagTreeCurrentChangeRespVO.setVersionStatus(tagTreeVersion == null
                ? TagTreeVersionStatusEnum.DRAFT.getCode() : tagTreeVersion.getStatus());
        tagTreeCurrentChangeRespVO.setEditable(tagTreeVersion == null
                || TagTreeVersionStatusEnum.DRAFT.getCode().equals(tagTreeVersion.getStatus()));
        tagTreeCurrentChangeRespVO.setTotalCategories(tagTreeRespVO.getTotalCategories());
        tagTreeCurrentChangeRespVO.setTotalTags(tagTreeRespVO.getTotalTags());
        tagTreeCurrentChangeRespVO.setTree(tagTreeRespVO.getTree());
        return tagTreeCurrentChangeRespVO;
    }

    private void applyProgress(List<TagTreeNodeRespVO> nodes, Map<String, TagProgressRow> progressByKey) {
        for (TagTreeNodeRespVO node : nodes) {
            if (node.getChildren() != null) {
                applyProgress(node.getChildren(), progressByKey);
            }
            if (node.getTags() == null) {
                continue;
            }
            for (TagTreeTagRespVO tag : node.getTags()) {
                List<String> values = configuredValues(tag);
                if (values.isEmpty()) {
                    values = List.of("无固定值");
                }
                List<TagTreeTagValueProgressRespVO> details = values.stream().distinct().map(value -> {
                    TagTreeTagValueProgressRespVO detail = new TagTreeTagValueProgressRespVO();
                    detail.setTagValue(value);
                    TagProgressRow row = progressByKey.get(progressKey(tag.getTagCode(), value));
                    detail.setIsTagged(row != null && "是".equals(row.getIsTagged()));
                    detail.setTaggedClipCnt(row == null ? 0L : row.getTaggedClipCnt());
                    detail.setTaggedValuedClipCnt(row == null ? 0L : row.getTaggedValuedClipCnt());
                    detail.setTaggedFrameCnt(row == null ? 0L : row.getTaggedFrameCnt());
                    return detail;
                }).toList();
                tag.setValueProgress(details);
            }
        }
    }

    private List<String> configuredValues(TagTreeTagRespVO tag) {
        if (!("ENUM".equalsIgnoreCase(tag.getValueType()) || "BOOL".equalsIgnoreCase(tag.getValueType()))) {
            return List.of();
        }
        Object config = tag.getValueConfig();
        if (config instanceof List<?> list) {
            return list.stream().filter(String.class::isInstance).map(String.class::cast).toList();
        }
        return List.of();
    }

    private String progressKey(String tagCode, String tagValue) {
        return tagCode + "\u0000" + tagValue;
    }

    /**
     * 只返回指定父目录的直接子目录，不递归返回后代目录和标签。
     *
     * <p>上线范围直接读取发布表；草稿和历史范围读取版本快照索引；草稿范围尚无变更版本时以上线树为基线现算。</p>
     */
    @Override
    public TagTreeNodeListRespVO getTagTreeNodeList(TagTreeNodeQueryReqVO tagTreeNodeQueryReqVO) {
        TagTreeScopeEnum tagTreeScope = requireTagTreeScope(
                tagTreeNodeQueryReqVO.getScope(), tagTreeNodeQueryReqVO.getTagTreeVersionCode());
        String parentTagCategoryCode = normalizeParentTagCategoryCode(
                tagTreeNodeQueryReqVO.getParentCategoryCode());
        TagCategoryPageQuery tagCategoryPageQuery = buildTagCategoryPageQuery(
                tagTreeNodeQueryReqVO, parentTagCategoryCode);
        if (TagTreeScopeEnum.ACTIVE == tagTreeScope) {
            return getActiveTagTreeNodeList(tagCategoryPageQuery);
        }
        TagTreeVersionDO tagTreeVersion = resolveSnapshotVersion(
                tagTreeScope, tagTreeNodeQueryReqVO.getTagTreeVersionCode());
        TagTreeNodeListRespVO tagTreeNodeListRespVO = buildVersionMetadata(
                tagTreeVersion, TagTreeScopeEnum.CURRENT_CHANGE == tagTreeScope);
        TagTreeSnapshotIndex tagTreeSnapshotIndex = resolveSnapshotIndex(tagTreeVersion);
        PageResult<TagCategoryDTO> tagCategoryPage = tagTreeSnapshotIndex.getTagCategoryPage(tagCategoryPageQuery);
        tagTreeNodeListRespVO.setCategories(tagCategoryPage.getList().stream()
                .map(tagCategory -> TagTreeConvert.toTagTreeCategoryRespVO(
                        tagCategory, tagTreeSnapshotIndex.hasChildTagCategory(tagCategory.getCategoryCode())))
                .toList());
        tagTreeNodeListRespVO.setTotal(tagCategoryPage.getTotal());
        return tagTreeNodeListRespVO;
    }

    /** 分页返回目录直接挂载的标签，调用方先通过目录接口定位具体目录。 */
    @Override
    public PageResult<TagTreeTagRespVO> getTagTreeTagPage(TagTreeTagPageReqVO tagTreeTagPageReqVO) {
        TagTreeScopeEnum tagTreeScope = requireTagTreeScope(
                tagTreeTagPageReqVO.getScope(), tagTreeTagPageReqVO.getTagTreeVersionCode());
        TagDefinitionPageQuery tagDefinitionPageQuery = buildTagDefinitionPageQuery(tagTreeTagPageReqVO);
        if (TagTreeScopeEnum.ACTIVE == tagTreeScope) {
            PageResult<TagDefinitionDO> tagDefinitionPage = tagDefinitionRepository.selectPage(tagDefinitionPageQuery);
            return new PageResult<>(tagDefinitionPage.getList().stream()
                    .map(TagTreeConvert::toTagTreeTagRespVO).toList(), tagDefinitionPage.getTotal());
        }
        TagTreeVersionDO tagTreeVersion = resolveSnapshotVersion(
                tagTreeScope, tagTreeTagPageReqVO.getTagTreeVersionCode());
        PageResult<TagDefinitionDTO> tagDefinitionPage = resolveSnapshotIndex(tagTreeVersion)
                .getTagDefinitionPage(tagDefinitionPageQuery);
        return new PageResult<>(tagDefinitionPage.getList().stream()
                .map(TagTreeConvert::toTagTreeTagRespVO).toList(), tagDefinitionPage.getTotal());
    }

    /**
     * 按目录编码展开该目录及其全部子孙目录下的标签编码。
     *
     * <p>先用 selectByCode 拿到目录物化路径 category_path，再用前缀匹配一把捞出子树下全部标签编码，
     * 走 idx_infra_tag_category_path 索引，避免解析整棵标签树快照。目录不存在直接返回空集合，
     * 与标签结果分页 getResultPage 的 categoryCode 兜底口径一致，不抛异常。</p>
     */
    @Override
    public List<String> listDescendantTagCodes(String categoryCode) {
        if (categoryCode == null || categoryCode.isBlank()) {
            return List.of();
        }
        String trimmedCategoryCode = categoryCode.trim();
        TagCategoryDO tagCategory = tagCategoryRepository.selectByCode(trimmedCategoryCode);
        if (tagCategory == null) {
            log.warn("[listDescendantTagCodes] 目录不存在，返回空标签集合，categoryCode={}", trimmedCategoryCode);
            return List.of();
        }
        List<String> tagCodeList = tagDefinitionRepository.selectTagCodesByCategoryPath(tagCategory.getCategoryPath());
        log.info("[listDescendantTagCodes] 目录展开完成，categoryCode={}, categoryPath={}, tagCodeCount={}", trimmedCategoryCode, tagCategory.getCategoryPath(), tagCodeList.size());
        return tagCodeList;
    }

    /**
     * 查询上线目录时额外聚合一次下级目录父编号，仅用于计算 hasChildren。
     *
     * <p>这里不加载下级目录实体，避免根目录查询间接读取大量第二层目录。</p>
     */
    private TagTreeNodeListRespVO getActiveTagTreeNodeList(TagCategoryPageQuery tagCategoryPageQuery) {
        PageResult<TagCategoryDO> tagCategoryPage = tagCategoryRepository.selectPage(tagCategoryPageQuery);
        List<String> directTagCategoryCodeList = tagCategoryPage.getList().stream()
                .map(TagCategoryDO::getCategoryCode).toList();
        Set<String> parentTagCategoryCodeSet = new HashSet<>(
                tagCategoryRepository.selectExistingParentCodeList(directTagCategoryCodeList));
        TagTreeVersionDO activeTagTreeVersion = tagDraftManager.getActiveVersionMetadata();
        TagTreeNodeListRespVO tagTreeNodeListRespVO = activeTagTreeVersion == null
                ? new TagTreeNodeListRespVO() : buildVersionMetadata(activeTagTreeVersion, false);
        tagTreeNodeListRespVO.setEditable(false);
        tagTreeNodeListRespVO.setCategories(tagCategoryPage.getList().stream()
                .map(tagCategory -> TagTreeConvert.toTagTreeCategoryRespVO(
                        tagCategory, parentTagCategoryCodeSet.contains(tagCategory.getCategoryCode())))
                .toList());
        tagTreeNodeListRespVO.setTotal(tagCategoryPage.getTotal());
        return tagTreeNodeListRespVO;
    }

    /**
     * 将目录接口参数下沉为 Repository 查询对象；关键字是否改变查询范围由 Repository 统一处理。
     */
    private TagCategoryPageQuery buildTagCategoryPageQuery(
            TagTreeNodeQueryReqVO tagTreeNodeQueryReqVO, String parentTagCategoryCode) {
        TagCategoryPageQuery tagCategoryPageQuery = new TagCategoryPageQuery();
        tagCategoryPageQuery.setPageNo(tagTreeNodeQueryReqVO.getPageNo());
        tagCategoryPageQuery.setPageSize(tagTreeNodeQueryReqVO.getPageSize());
        tagCategoryPageQuery.setParentTagCategoryCode(parentTagCategoryCode);
        tagCategoryPageQuery.setTagCategoryKeyword(tagTreeNodeQueryReqVO.getKeyword());
        return tagCategoryPageQuery;
    }

    /**
     * 将查询范围解析为具体版本。元数据查询刻意排除 snapshot_data 和 diff_data 大字段。
     */
    private TagTreeVersionDO resolveSnapshotVersion(TagTreeScopeEnum tagTreeScope, String tagTreeVersionCode) {
        if (TagTreeScopeEnum.CURRENT_CHANGE == tagTreeScope) {
            return tagDraftManager.getCurrentChangeVersionMetadata();
        }
        TagTreeVersionDO tagTreeVersion = tagTreeVersionRepository.selectMetadataByCode(tagTreeVersionCode);
        if (tagTreeVersion == null) {
            throw exception(TAG_VERSION_NOT_EXISTS);
        }
        return tagTreeVersion;
    }

    /**
     * 解析快照索引；CURRENT_CHANGE 无变更版本时以上线树为基线现算虚拟草稿，与写路径自动建草稿同基线。
     */
    private TagTreeSnapshotIndex resolveSnapshotIndex(TagTreeVersionDO tagTreeVersion) {
        if (tagTreeVersion != null) {
            return tagDraftManager.getSnapshotIndex(tagTreeVersion);
        }
        return new TagTreeSnapshotIndex(tagDraftManager.getDraftSeedTree());
    }

    /**
     * VERSION 范围必须显式指定版本，其他范围由状态机确定目标版本。
     */
    private TagTreeScopeEnum requireTagTreeScope(String tagTreeScopeValue, String tagTreeVersionCode) {
        TagTreeScopeEnum tagTreeScope = TagTreeScopeEnum.valueOfScope(tagTreeScopeValue);
        if (tagTreeScope == null || TagTreeScopeEnum.VERSION == tagTreeScope
                && (tagTreeVersionCode == null || tagTreeVersionCode.isBlank())) {
            throw exception(TAG_TREE_QUERY_SCOPE_INVALID);
        }
        return tagTreeScope;
    }

    /**
     * 只有 CURRENT_CHANGE 范围下的草稿版本允许前端显示编辑入口。
     *
     * <p>版本为空表示 CURRENT_CHANGE 下尚无变更版本，此时返回以上线树为基线的虚拟草稿元数据。</p>
     */
    private TagTreeNodeListRespVO buildVersionMetadata(TagTreeVersionDO tagTreeVersion, boolean currentChangeScope) {
        TagTreeNodeListRespVO tagTreeNodeListRespVO = new TagTreeNodeListRespVO();
        if (tagTreeVersion == null) {
            tagTreeNodeListRespVO.setTagTreeVersionCode("");
            tagTreeNodeListRespVO.setTagTreeVersionStatus(TagTreeVersionStatusEnum.DRAFT.getCode());
            tagTreeNodeListRespVO.setEditable(currentChangeScope);
            return tagTreeNodeListRespVO;
        }
        tagTreeNodeListRespVO.setTagTreeVersionCode(tagTreeVersion.getVersionCode());
        tagTreeNodeListRespVO.setTagTreeVersionStatus(tagTreeVersion.getStatus());
        tagTreeNodeListRespVO.setEditable(currentChangeScope
                && TagTreeVersionStatusEnum.DRAFT.getCode().equals(tagTreeVersion.getStatus()));
        return tagTreeNodeListRespVO;
    }

    /**
     * 将接口查询条件下沉为 Repository 查询对象，Controller 不参与对象转换。
     */
    private TagDefinitionPageQuery buildTagDefinitionPageQuery(TagTreeTagPageReqVO tagTreeTagPageReqVO) {
        TagDefinitionPageQuery tagDefinitionPageQuery = new TagDefinitionPageQuery();
        tagDefinitionPageQuery.setPageNo(tagTreeTagPageReqVO.getPageNo());
        tagDefinitionPageQuery.setPageSize(tagTreeTagPageReqVO.getPageSize());
        tagDefinitionPageQuery.setTagCategoryCode(tagTreeTagPageReqVO.getCategoryCode());
        tagDefinitionPageQuery.setTagDefinitionKeyword(tagTreeTagPageReqVO.getKeyword());
        tagDefinitionPageQuery.setTagValueType(tagTreeTagPageReqVO.getValueType());
        tagDefinitionPageQuery.setTagDefinitionStatus(normalizeTagDefinitionStatus(tagTreeTagPageReqVO.getStatus()));
        return tagDefinitionPageQuery;
    }

    /**
     * 启用状态枚举只有启用和下线两值；调用方用 0 表示不限，归一为 null 避免被当成等值过滤条件。
     */
    private Integer normalizeTagDefinitionStatus(Integer tagDefinitionStatus) {
        return tagDefinitionStatus != null && TagEnableStatusEnum.isValid(tagDefinitionStatus)
                ? tagDefinitionStatus : null;
    }

    private String normalizeParentTagCategoryCode(String parentTagCategoryCode) {
        return parentTagCategoryCode == null
                ? TagCategoryDO.ROOT_PARENT_CATEGORY_CODE : parentTagCategoryCode.trim();
    }

    /**
     * 当前上线版本的可用树查询结果。
     */
    private record PublishedTagTreeCache(String cacheKey, TagTreeRespVO tagTreeRespVO) {
    }
}
