package com.deepway.adc.datamini.repository.tag;

import com.deepway.adc.datamini.dal.dataobject.tag.TagUsageDO;
import com.deepway.adc.datamini.dal.mapper.tag.TagUsageMapper;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;

/**
 * 标签使用登记 Repository。表只有几千行，所有查询都落在 (tag_code, tag_value) 唯一索引上，
 * 耗时与 infra_tag_result 的数据量完全无关。
 */
@Repository
@Slf4j
public class TagUsageRepository {

    private static final int TAG_CODE_QUERY_BATCH_SIZE = 500;
    private static final int TAG_VALUE_QUERY_BATCH_SIZE = 500;
    private static final int UPSERT_BATCH_SIZE = 500;

    @Resource
    private TagUsageMapper tagUsageMapper;

    /** 幂等登记，已存在的行不会被改动，重复调用安全。 */
    public void upsertBatch(List<TagUsageDO> tagUsageList) {
        if (tagUsageList == null || tagUsageList.isEmpty()) {
            return;
        }
        for (int startIndex = 0; startIndex < tagUsageList.size(); startIndex += UPSERT_BATCH_SIZE) {
            int endIndex = Math.min(startIndex + UPSERT_BATCH_SIZE, tagUsageList.size());
            tagUsageMapper.upsertBatch(tagUsageList.subList(startIndex, endIndex));
        }
    }

    /** 返回入参里确实产生过打标结果的标签编码；不限定 tag_value，有任何一行就算用过。 */
    public Set<String> selectUsedTagCodes(Collection<String> tagDefinitionCodeCollection) {
        List<String> tagDefinitionCodeList = normalize(tagDefinitionCodeCollection);
        Set<String> usedTagCodeSet = new LinkedHashSet<>();
        for (int startIndex = 0; startIndex < tagDefinitionCodeList.size(); startIndex += TAG_CODE_QUERY_BATCH_SIZE) {
            int endIndex = Math.min(startIndex + TAG_CODE_QUERY_BATCH_SIZE, tagDefinitionCodeList.size());
            usedTagCodeSet.addAll(tagUsageMapper.selectUsedTagCodeList(tagDefinitionCodeList.subList(startIndex, endIndex)));
        }
        return usedTagCodeSet;
    }

    /** 返回入参里确实被打过标的选项值；空串和空白值一律剔除，避免误命中标签级哨兵行。 */
    public Set<String> selectUsedTagValues(String tagDefinitionCode, Collection<String> tagValueCollection) {
        if (tagDefinitionCode == null || tagDefinitionCode.isBlank()) {
            return Set.of();
        }
        List<String> tagValueList = normalize(tagValueCollection);
        Set<String> usedTagValueSet = new LinkedHashSet<>();
        for (int startIndex = 0; startIndex < tagValueList.size(); startIndex += TAG_VALUE_QUERY_BATCH_SIZE) {
            int endIndex = Math.min(startIndex + TAG_VALUE_QUERY_BATCH_SIZE, tagValueList.size());
            usedTagValueSet.addAll(tagUsageMapper.selectUsedTagValueList(tagDefinitionCode, tagValueList.subList(startIndex, endIndex)));
        }
        return usedTagValueSet;
    }

    /** 全量加载登记行，供内存名单在启动时重建。 */
    public List<TagUsageDO> selectAllUsage() {
        return tagUsageMapper.selectAllUsage();
    }

    private List<String> normalize(Collection<String> rawValueCollection) {
        if (rawValueCollection == null || rawValueCollection.isEmpty()) {
            return List.of();
        }
        return rawValueCollection.stream().filter(Objects::nonNull).filter(rawValue -> !rawValue.isBlank()).distinct().toList();
    }
}
