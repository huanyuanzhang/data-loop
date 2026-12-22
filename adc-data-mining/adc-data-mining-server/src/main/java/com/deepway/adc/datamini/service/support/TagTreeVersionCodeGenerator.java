package com.deepway.adc.datamini.service.support;

import java.util.Collection;
import java.util.Comparator;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 标签树版本号生成器。
 *
 * <p>版本号使用语义化格式 {@code v主版本.次版本.修订号}，自动创建草稿时递增修订号，
 * 每满 {@value #VERSION_PART_BASE} 进一位（修订号溢出进次版本、次版本溢出进主版本），
 * 避免修订号无限增大，也保证版本号在已有版本集合中保持唯一。</p>
 */
public final class TagTreeVersionCodeGenerator {

    private static final String INITIAL_VERSION_CODE = "v1.0.0";
    private static final int VERSION_PART_BASE = 10;
    private static final Pattern SEMANTIC_VERSION_PATTERN = Pattern.compile("^v(\\d+)\\.(\\d+)\\.(\\d+)$");
    private static final Comparator<SemanticVersion> SEMANTIC_VERSION_COMPARATOR = Comparator
            .comparingLong(SemanticVersion::majorVersion)
            .thenComparingLong(SemanticVersion::minorVersion)
            .thenComparingLong(SemanticVersion::patchVersion);

    private TagTreeVersionCodeGenerator() {
    }

    /**
     * 根据已有版本号生成下一个标签树版本号。
     *
     * <p>历史上存在的时间戳版本号会被忽略；没有合法语义版本时从 {@code v1.0.0} 开始。
     * 修订号递增到 {@value #VERSION_PART_BASE} 时进位到次版本，次版本同理进位到主版本，
     * 因此历史遗留的超大修订号（如 {@code v1.0.42}）会被折算进次版本（{@code v1.4.3}）。</p>
     *
     * @param existingVersionCodeCollection 已存在的版本号集合
     * @return 下一个唯一的语义化版本号
     */
    public static String nextVersionCode(Collection<String> existingVersionCodeCollection) {
        SemanticVersion latestSemanticVersion = existingVersionCodeCollection == null
                ? null : existingVersionCodeCollection.stream()
                .map(TagTreeVersionCodeGenerator::parseSemanticVersion)
                .filter(semanticVersion -> semanticVersion != null)
                .max(SEMANTIC_VERSION_COMPARATOR)
                .orElse(null);
        if (latestSemanticVersion == null) {
            return INITIAL_VERSION_CODE;
        }
        if (latestSemanticVersion.patchVersion() == Long.MAX_VALUE) {
            throw new IllegalStateException("标签树版本号修订号已达到最大值");
        }
        long majorVersion = latestSemanticVersion.majorVersion();
        long minorVersion = latestSemanticVersion.minorVersion();
        long patchVersion = latestSemanticVersion.patchVersion() + 1;
        // 每满 VERSION_PART_BASE 进一位：修订号溢出进次版本，次版本溢出进主版本，避免修订号无限增大。
        if (patchVersion >= VERSION_PART_BASE) {
            minorVersion += patchVersion / VERSION_PART_BASE;
            patchVersion %= VERSION_PART_BASE;
        }
        if (minorVersion >= VERSION_PART_BASE) {
            majorVersion += minorVersion / VERSION_PART_BASE;
            minorVersion %= VERSION_PART_BASE;
        }
        return "v" + majorVersion + "." + minorVersion + "." + patchVersion;
    }

    /**
     * 解析单个版本号；不符合语义化版本格式的历史值不参与版本计算。
     */
    private static SemanticVersion parseSemanticVersion(String versionCode) {
        if (versionCode == null || versionCode.isBlank()) {
            return null;
        }
        Matcher semanticVersionMatcher = SEMANTIC_VERSION_PATTERN.matcher(versionCode);
        if (!semanticVersionMatcher.matches()) {
            return null;
        }
        try {
            return new SemanticVersion(Long.parseLong(semanticVersionMatcher.group(1)),
                    Long.parseLong(semanticVersionMatcher.group(2)),
                    Long.parseLong(semanticVersionMatcher.group(3)));
        } catch (NumberFormatException exception) {
            return null;
        }
    }

    private record SemanticVersion(long majorVersion, long minorVersion, long patchVersion) {
    }
}
