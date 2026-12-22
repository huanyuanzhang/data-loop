package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.controller.vo.tag.TagTreeNodeRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeTagRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerErrorCodes;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerTagItemReqVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerTagRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerTagSaveRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerTagValueTreeNodeRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerTagValueTreeTagRespVO;
import com.deepway.adc.datamini.dal.dataobject.TaggerTagCountDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerTagDO;
import com.deepway.adc.datamini.enums.tag.TagValueTypeEnum;
import com.deepway.adc.datamini.repository.TaggerTagRepository;
import com.deepway.adc.datamini.service.TagTreeService;
import com.deepway.adc.framework.common.exception.ServiceException;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.BeanUtils;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Tagger 标签关联服务：维护 tagger 的标签清单（tagger_tag，值粒度：一行 = 一个标签值）。
 * <p>
 * 定位键统一用 taggerCode：线上表只有 tagger_code 列，且存在清单已入表但 tagger 未登记的打标器，
 * 用 taggerId 定位既要多一次换码查询、也读不到未登记的清单。
 * <p>
 * 写入前一律以「当前发布标签树」为准校验标签编码与标签值，值类型（tag_value_type）也由标签树推导，
 * 不接受前端传值，避免前端与标签定义不一致。
 */
@Slf4j
@Service
public class TaggerTagService {

    /** tagger_tag.remark 列宽 VARCHAR(512)，超长在入口拒掉，不留到落库时报错 */
    private static final int REMARK_MAX_LENGTH = 512;

    /** tagger_tag.tag_value 列宽 VARCHAR(128) */
    private static final int TAG_VALUE_MAX_LENGTH = 128;

    /** 未删除标记（tagger_tag.deleted） */
    private static final int NOT_DELETED = 0;

    /**
     * 非枚举类标签（NUMBER / STRING / BOOL / JSON）不逐值登记，tag_value 落空串哨兵：
     * PG 唯一索引里 NULL 互不相等，用 NULL 会让同一标签被反复插入。
     */
    private static final String NON_ENUM_TAG_VALUE = "";

    /** 批内去重键分隔符，取不可能出现在编码里的控制字符 */
    private static final String UK_SEPARATOR = "\u0001";

    @Resource
    private TaggerTagRepository taggerTagRepository;
    @Resource
    private TagTreeService tagTreeService;

    /**
     * 某 tagger 的标签关联清单（值粒度）。
     * <p>
     * 不校验 tagger 是否已登记：线上 tagger_tag 里有清单但 tagger 表未登记的打标器
     * （如 ConeChannelTagger）也要能读到。
     */
    public List<TaggerTagRespVO> list(String taggerCode) {
        String resolvedTaggerCode = requireTaggerCode(taggerCode);
        return taggerTagRepository.selectByTaggerCode(resolvedTaggerCode).stream()
                .map(this::convertToRespVO).collect(Collectors.toList());
    }

    /** 返回标签树中已在任一有效 tagger_tag 记录里出现过的标签值树。 */
    public List<TaggerTagValueTreeNodeRespVO> listTaggedTagValueTree() {
        return buildTagValueTree(true);
    }

    /** 返回标签树中尚未在任何有效 tagger_tag 记录里出现过的标签值树。 */
    public List<TaggerTagValueTreeNodeRespVO> listUntaggedTagValueTree() {
        return buildTagValueTree(false);
    }

    private List<TaggerTagValueTreeNodeRespVO> buildTagValueTree(boolean tagged) {
        Map<String, Set<String>> taggedValues = new HashMap<>();
        for (TaggerTagDO row : taggerTagRepository.selectAllActiveTagValues()) {
            taggedValues.computeIfAbsent(row.getTagCode(), key -> new LinkedHashSet<>()).add(row.getTagValue());
        }
        TagTreeRespVO publishedTree = tagTreeService.getPublishedTagTree();
        if (publishedTree == null || publishedTree.getTree() == null) {
            return List.of();
        }
        return publishedTree.getTree().stream()
                .map(node -> toTagValueTreeNode(node, taggedValues, tagged))
                .filter(java.util.Objects::nonNull)
                .collect(Collectors.toList());
    }

    private TaggerTagValueTreeNodeRespVO toTagValueTreeNode(TagTreeNodeRespVO source,
                                                             Map<String, Set<String>> taggedValues,
                                                             boolean tagged) {
        TaggerTagValueTreeNodeRespVO target = new TaggerTagValueTreeNodeRespVO();
        target.setCategoryCode(source.getCategoryCode());
        target.setCategoryName(source.getCategoryName());
        target.setLevel(source.getLevel());
        target.setCategoryPath(source.getCategoryPath());
        target.setChildren(source.getChildren() == null ? List.of() : source.getChildren().stream()
                .map(child -> toTagValueTreeNode(child, taggedValues, tagged))
                .filter(java.util.Objects::nonNull)
                .collect(Collectors.toList()));
        target.setTags(source.getTags() == null ? List.of() : source.getTags().stream()
                .map(tag -> toTagValueTreeTag(tag, taggedValues, tagged))
                .filter(java.util.Objects::nonNull)
                .collect(Collectors.toList()));
        return target.getChildren().isEmpty() && target.getTags().isEmpty() ? null : target;
    }

    private TaggerTagValueTreeTagRespVO toTagValueTreeTag(TagTreeTagRespVO source,
                                                           Map<String, Set<String>> taggedValues,
                                                           boolean tagged) {
        TaggerTagValueTreeTagRespVO target = new TaggerTagValueTreeTagRespVO();
        target.setTagCode(source.getTagCode());
        target.setTagName(source.getTagName());
        target.setCategoryCode(source.getCategoryCode());
        target.setTagPath(source.getTagPath());
        target.setValueType(source.getValueType());
        List<String> configuredValues = toEnumValueSet(source.getValueConfig()).stream().toList();
        Set<String> usedValues = taggedValues.getOrDefault(source.getTagCode(), Set.of());
        List<String> matchedValues = configuredValues.stream()
                .filter(value -> usedValues.contains(value) == tagged)
                .collect(Collectors.toList());
        if (matchedValues.isEmpty()) {
            return null;
        }
        target.setTagValues(matchedValues);
        return target;
    }

    /**
     * 批量保存标签清单（接口 ③，也是接口 ⑥ 一站式创建的初始清单入口）。
     * <p>
     * 校验以当前发布标签树为准，任一 item 不合法则整批拒绝（不落库任何一行）：
     * 标签编码不在树中 → 31013；ENUM 取值不在枚举域内、或非枚举类标签填了值 → 31014。
     * <p>
     * 幂等：已有活跃关联计入 skipped；同键的历史逻辑删除行复活复用（覆盖 remark 与值类型）；
     * 其余新增计入 added。同一批内的重复项按一次处理，不重复计数。
     */
    @Transactional(rollbackFor = Exception.class)
    public TaggerTagSaveRespVO batchSave(String taggerCode, List<TaggerTagItemReqVO> items) {
        String resolvedTaggerCode = requireTaggerCode(taggerCode);
        if (items == null || items.isEmpty()) {
            throw new ServiceException(TaggerErrorCodes.PARAM_INVALID, "标签清单 items 不能为空");
        }
        Map<String, TagTreeTagRespVO> publishedTagMap = loadPublishedTagMap();
        Collection<TaggerTagDO> rowsToSave = normalizeItems(resolvedTaggerCode, items, publishedTagMap);

        int added = 0;
        int skipped = 0;
        for (TaggerTagDO row : rowsToSave) {
            TaggerTagDO existing = taggerTagRepository.selectByUk(row.getTaggerCode(), row.getTagCode(), row.getTagValue());
            if (existing != null && Integer.valueOf(NOT_DELETED).equals(existing.getDeleted())) {
                skipped++;
                continue;
            }
            if (existing != null) {
                // 复活历史逻辑删除行；返回 0 说明被并发事务抢先复活，按跳过计
                if (taggerTagRepository.reviveById(existing.getId(), row.getRemark(), row.getTagValueType()) > 0) {
                    added++;
                } else {
                    skipped++;
                }
                continue;
            }
            // ON CONFLICT DO NOTHING：并发抢插时返回 0，按跳过计（PG 语句报错会整事务 aborted，不能靠捕获异常续跑）
            if (taggerTagRepository.insert(row) > 0) {
                added++;
            } else {
                skipped++;
            }
        }

        TaggerTagSaveRespVO resp = new TaggerTagSaveRespVO();
        resp.setAdded(added);
        resp.setSkipped(skipped);
        log.info("[TaggerTagService] 标签清单保存完成, taggerCode={}, 提交={}, added={}, skipped={}",
                resolvedTaggerCode, items.size(), added, skipped);
        return resp;
    }

    /**
     * 按主键逻辑删除单条标签关联（接口 ④）。
     * 不存在或已删除 → 31008。
     */
    public boolean delete(Long id) {
        if (id == null) {
            throw new ServiceException(TaggerErrorCodes.PARAM_INVALID, "id 不能为空");
        }
        TaggerTagDO row = taggerTagRepository.selectById(id);
        if (row == null || !Integer.valueOf(NOT_DELETED).equals(row.getDeleted())) {
            throw new ServiceException(TaggerErrorCodes.BINDING_NOT_FOUND, "标签关联不存在或已删除: " + id);
        }
        taggerTagRepository.logicalDeleteById(id);
        log.info("[TaggerTagService] 标签关联已删除, id={}, taggerCode={}, tagCode={}, tagValue={}",
                id, row.getTaggerCode(), row.getTagCode(), row.getTagValue());
        return true;
    }

    /**
     * 按标签维度删除某 tagger 名下该标签的全部有效关联（接口 ⑤），返回删除行数（0 也是正常结果）。
     * <p>
     * 这里不校验标签是否还在发布标签树中：标签下线后遗留的关联行同样需要能清掉。
     */
    public int deleteByTag(String taggerCode, String tagCode) {
        String resolvedTaggerCode = requireTaggerCode(taggerCode);
        String resolvedTagCode = requireTagCode(tagCode);
        int deleted = taggerTagRepository.logicalDeleteByTag(resolvedTaggerCode, resolvedTagCode);
        log.info("[TaggerTagService] 按标签删除关联, taggerCode={}, tagCode={}, deleted={}",
                resolvedTaggerCode, resolvedTagCode, deleted);
        return deleted;
    }

    // ==================== 供 TaggerService 列表页复用的聚合查询 ====================

    /**
     * 标签反查：命中该标签（tagValue 非空时再按标签值收窄）的 tagger_code 列表。
     * <p>
     * tagger_tag 里可能存在 tagger 表未登记的编码，这些编码进列表页 IN 条件后自然被过滤掉，
     * 「命中几家」以列表页 total 为准。
     */
    public List<String> listTaggerCodesByTag(String tagCode, String tagValue) {
        String resolvedTagCode = requireTagCode(tagCode);
        String resolvedTagValue = tagValue == null || tagValue.isBlank() ? null : tagValue.trim();
        return taggerTagRepository.selectTaggerCodeCountsByTag(resolvedTagCode, resolvedTagValue).stream()
                .map(TaggerTagCountDO::getTaggerCode).collect(Collectors.toList());
    }

    /**
     * 批量取「标签个数」：一次 GROUP BY 覆盖当页全部 tagger，避免逐行查询造成 N+1。
     * 未命中的 tagger_code 不在返回 Map 里，由调用方按 0 处理。
     */
    public Map<String, Integer> countTagCntByTaggerCodes(Collection<String> taggerCodes) {
        if (taggerCodes == null || taggerCodes.isEmpty()) {
            return Map.of();
        }
        Map<String, Integer> tagCntMap = new HashMap<>();
        for (TaggerTagCountDO count : taggerTagRepository.countGroupByTaggerCodes(List.copyOf(taggerCodes))) {
            tagCntMap.put(count.getTaggerCode(), count.getTagCnt());
        }
        return tagCntMap;
    }

    // ==================== 校验与归一化 ====================

    /**
     * 逐项按发布标签树校验并归一化成待写行，同批内重复项（同 taggerCode + tagCode + tagValue）只保留第一条。
     */
    private Collection<TaggerTagDO> normalizeItems(String taggerCode, List<TaggerTagItemReqVO> items,
                                                   Map<String, TagTreeTagRespVO> publishedTagMap) {
        Map<String, TaggerTagDO> rowByUk = new LinkedHashMap<>();
        for (TaggerTagItemReqVO item : items) {
            if (item == null) {
                throw new ServiceException(TaggerErrorCodes.PARAM_INVALID, "标签清单 items 存在空项");
            }
            String tagCode = requireTagCode(item.getTagCode());
            TagTreeTagRespVO publishedTag = publishedTagMap.get(tagCode);
            if (publishedTag == null) {
                throw new ServiceException(TaggerErrorCodes.TAG_CODE_INVALID, "标签不在当前发布标签树中: " + tagCode);
            }
            String valueType = publishedTag.getValueType();
            String tagValue = resolveTagValue(tagCode, valueType, publishedTag.getValueConfig(), item.getTagValue());
            String uk = tagCode + UK_SEPARATOR + tagValue;
            if (rowByUk.containsKey(uk)) {
                continue;
            }
            TaggerTagDO row = new TaggerTagDO();
            row.setTaggerCode(taggerCode);
            row.setTagCode(tagCode);
            row.setTagValue(tagValue);
            row.setTagValueType(valueType);
            row.setRemark(normalizeRemark(item.getRemark()));
            rowByUk.put(uk, row);
        }
        return rowByUk.values();
    }

    /**
     * 标签值归一化：ENUM 必须落在标签定义的枚举取值域内并原样保存名称；
     * 其余值类型不逐值登记，必须为空，统一落空串哨兵。
     */
    private String resolveTagValue(String tagCode, String valueType, Object valueConfig, String rawTagValue) {
        String tagValue = rawTagValue == null ? NON_ENUM_TAG_VALUE : rawTagValue.trim();
        if (!TagValueTypeEnum.ENUM.getCode().equals(valueType)) {
            if (!tagValue.isEmpty()) {
                throw new ServiceException(TaggerErrorCodes.TAG_VALUE_INVALID,
                        "标签 " + tagCode + " 的值类型为 " + valueType + "，不逐值登记，tagValue 必须为空");
            }
            return NON_ENUM_TAG_VALUE;
        }
        if (tagValue.isEmpty()) {
            throw new ServiceException(TaggerErrorCodes.TAG_VALUE_INVALID, "枚举标签 " + tagCode + " 的 tagValue 不能为空");
        }
        if (tagValue.length() > TAG_VALUE_MAX_LENGTH) {
            throw new ServiceException(TaggerErrorCodes.TAG_VALUE_INVALID,
                    "标签 " + tagCode + " 的 tagValue 超过 " + TAG_VALUE_MAX_LENGTH + " 字符");
        }
        Set<String> enumValueSet = toEnumValueSet(valueConfig);
        if (enumValueSet.isEmpty()) {
            throw new ServiceException(TaggerErrorCodes.TAG_VALUE_INVALID, "枚举标签 " + tagCode + " 未配置可选值，无法登记标签值");
        }
        if (!enumValueSet.contains(tagValue)) {
            throw new ServiceException(TaggerErrorCodes.TAG_VALUE_INVALID,
                    "标签值不在标签 " + tagCode + " 的可选值内: " + tagValue);
        }
        return tagValue;
    }

    /**
     * 枚举取值域：发布树里 value_config 已解析成集合（元素为选项名称字符串），
     * 出现空白元素说明配置不可用，按「未配置」处理，让调用方给出明确报错而不是放过脏值。
     */
    private Set<String> toEnumValueSet(Object valueConfig) {
        if (!(valueConfig instanceof Collection<?> valueCollection)) {
            return Set.of();
        }
        Set<String> valueSet = new LinkedHashSet<>();
        for (Object value : valueCollection) {
            if (!(value instanceof String stringValue) || stringValue.isBlank()) {
                return Set.of();
            }
            valueSet.add(stringValue);
        }
        return valueSet;
    }

    private String normalizeRemark(String remark) {
        if (remark == null || remark.isBlank()) {
            return null;
        }
        String trimmed = remark.trim();
        if (trimmed.length() > REMARK_MAX_LENGTH) {
            throw new ServiceException(TaggerErrorCodes.PARAM_INVALID, "remark 超过 " + REMARK_MAX_LENGTH + " 字符");
        }
        return trimmed;
    }

    /**
     * 把当前发布标签树拍平成 tagCode → 标签定义 的映射；一次请求只建一次，供整批校验复用。
     * 发布树对象是共享缓存，这里只读不改。
     */
    private Map<String, TagTreeTagRespVO> loadPublishedTagMap() {
        TagTreeRespVO publishedTree = tagTreeService.getPublishedTagTree();
        Map<String, TagTreeTagRespVO> tagMap = new HashMap<>();
        if (publishedTree == null) {
            return tagMap;
        }
        collectTags(publishedTree.getTree(), tagMap);
        return tagMap;
    }

    /** 递归收集各级目录直接挂载的标签（发布树只暴露启用目录与启用标签）。 */
    private void collectTags(List<TagTreeNodeRespVO> nodes, Map<String, TagTreeTagRespVO> tagMap) {
        if (nodes == null) {
            return;
        }
        for (TagTreeNodeRespVO node : nodes) {
            if (node == null) {
                continue;
            }
            if (node.getTags() != null) {
                for (TagTreeTagRespVO tag : node.getTags()) {
                    if (tag != null && tag.getTagCode() != null) {
                        tagMap.putIfAbsent(tag.getTagCode(), tag);
                    }
                }
            }
            collectTags(node.getChildren(), tagMap);
        }
    }

    private String requireTaggerCode(String taggerCode) {
        if (taggerCode == null || taggerCode.isBlank()) {
            throw new ServiceException(TaggerErrorCodes.PARAM_INVALID, "taggerCode 不能为空");
        }
        return taggerCode.trim();
    }

    private String requireTagCode(String tagCode) {
        if (tagCode == null || tagCode.isBlank()) {
            throw new ServiceException(TaggerErrorCodes.PARAM_INVALID, "tagCode 不能为空");
        }
        return tagCode.trim();
    }

    // ==================== DO → VO 转换 ====================

    private TaggerTagRespVO convertToRespVO(TaggerTagDO source) {
        TaggerTagRespVO target = new TaggerTagRespVO();
        BeanUtils.copyProperties(source, target);
        return target;
    }
}
