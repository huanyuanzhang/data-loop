package com.deepway.adc.datamini.service.support;

import com.deepway.adc.datamini.dal.dataobject.tag.TagCategoryDO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagDefinitionDO;
import com.deepway.adc.datamini.repository.tag.TagCategoryRepository;
import com.deepway.adc.datamini.repository.tag.TagDefinitionRepository;
import jakarta.annotation.Resource;
import lombok.AllArgsConstructor;
import lombok.Getter;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Component;
import org.springframework.util.CollectionUtils;

import java.util.Arrays;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * 标签目录路径解析器 — 由 tagCode 批量解析出「编码路径 + 目录名称路径」
 * <p>
 * 从 {@code ClipDetailFetcher#buildTagDetailMap} 抽出，供 Clip 详情（{@code /clips/query}、
 * {@code /clips/getOne/byNo}）与 Clip 标签汇总（{@code /clips/tagSummary/byNo}）两条链路共用，
 * 避免同一份路径拼装逻辑复制两份后口径漂移。
 * <p>
 * 解析步骤：
 * <ol>
 *   <li>按 tagCode 查标签定义表（{@code infra_tag_definition}）拿 {@code tag_path}；</li>
 *   <li>小数点分割 tag_path，去掉末尾 tagCode 段，取前面各段 category_code，
 *       查标签类别表（{@code infra_tag_category}）拿 {@code category_name}；</li>
 *   <li>将 category_name 按路径顺序用 "." 拼接为 categoryNamePath，名称缺失时回落为 code。</li>
 * </ol>
 */
@Component
public class TagCategoryPathResolver {

    /** 路径分隔符（tag_path 与 categoryNamePath 共用同一分隔符） */
    private static final String PATH_SEPARATOR = "\\.";

    @Resource
    private TagDefinitionRepository tagDefinitionRepository;
    @Resource
    private TagCategoryRepository tagCategoryRepository;

    /**
     * 批量解析 tagCode → 目录路径。
     * <p>
     * 只发起两次批量查询（标签定义 + 标签类别），不在循环内逐条查库。
     * 未在标签定义表登记（或 tag_path 为空）的 tagCode 不出现在返回 Map 中，由调用方决定回落口径。
     *
     * @param tagCodes 标签编码集合，空白项自动忽略；为空时不发起任何查询
     * @return tagCode → 路径对，无命中时为空 Map
     */
    public Map<String, TagPath> resolve(Collection<String> tagCodes) {
        if (CollectionUtils.isEmpty(tagCodes)) {
            return Map.of();
        }
        List<String> distinctCodes = tagCodes.stream()
                .filter(StringUtils::isNotBlank)
                .distinct()
                .toList();
        if (distinctCodes.isEmpty()) {
            return Map.of();
        }

        // 1. 标签定义表取 tag_path（过滤 null 值：Collectors.toMap 遇 null value 会 NPE；
        //    空串保留，与抽出前 buildTagDetailMap 的口径一致，由调用方决定是否展示）
        Map<String, String> tagPathMap = tagDefinitionRepository.selectByTagDefinitionCodes(distinctCodes).stream()
                .filter(definition -> definition.getTagPath() != null)
                .collect(Collectors.toMap(TagDefinitionDO::getTagCode, TagDefinitionDO::getTagPath, (a, b) -> a));
        if (tagPathMap.isEmpty()) {
            return Map.of();
        }

        // 2. 解析 tag_path（去掉末尾 tagCode 段）提取 category_code，查标签类别表取 category_name
        List<String> categoryCodes = tagPathMap.values().stream()
                .filter(StringUtils::isNotBlank)
                .flatMap(path -> {
                    String[] parts = path.split(PATH_SEPARATOR);
                    return Arrays.stream(parts, 0, parts.length - 1);
                })
                .distinct()
                .toList();
        Map<String, String> categoryNameMap = tagCategoryRepository.selectByCategoryCodes(categoryCodes).stream()
                .collect(Collectors.toMap(TagCategoryDO::getCategoryCode, TagCategoryDO::getCategoryName, (a, b) -> a));

        // 3. 按路径顺序对照拼接 category_name
        Map<String, TagPath> result = new HashMap<>(tagPathMap.size());
        tagPathMap.forEach((tagCode, tagPath) -> result.put(tagCode, new TagPath(tagPath, categoryNamePath(tagPath, categoryNameMap))));
        return result;
    }

    /**
     * tag_path 去掉末尾 tagCode 段后逐段换成目录名称；路径空白或只有一段（无父目录）时返回 null。
     */
    private static String categoryNamePath(String tagPath, Map<String, String> categoryNameMap) {
        if (StringUtils.isBlank(tagPath)) {
            return null;
        }
        String[] parts = tagPath.split(PATH_SEPARATOR);
        if (parts.length <= 1) {
            return null;
        }
        return Arrays.stream(parts, 0, parts.length - 1)
                .map(code -> categoryNameMap.getOrDefault(code, code))
                .collect(Collectors.joining("."));
    }

    /**
     * 目录路径对：编码路径 + 名称路径。
     * <p>
     * 项目实体类写法规范要求 class 而非 public record，此处用 final 字段 + 仅 getter 保持不可变。
     */
    @Getter
    @AllArgsConstructor
    public static class TagPath {

        /** 编码路径（含末尾 tagCode 段），如 {@code cate_ego.cate_ego_basic_status.tag_ego_speed} */
        private final String tagPath;

        /** 目录名称路径（不含标签本身），如 {@code 自车.自车状态}；无父目录时为 null */
        private final String categoryNamePath;
    }
}
