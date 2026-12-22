package com.deepway.adc.datamini.dal.mapper;

import com.deepway.adc.datamini.enums.MiningTaskStatusEnum;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 挖掘任务状态枚举与 mapper XML 的一致性守卫（规范 §9.2）
 * <p>
 * mining_task / mining_task_round 的状态流转是数据库层的 CAS 语句，状态值直接写在
 * {@code MiningTaskMapper.xml} 与 {@code MiningTaskRoundMapper.xml} 的 SQL 里。Java 侧一律走
 * {@link MiningTaskStatusEnum}，SQL 侧的这些字面量没有编译器兜底，写错一个字母只会让 CAS
 * 静默匹配不到行、任务卡在原状态，不会报错。本测试把 XML 里出现的每个字符串字面量都拉出来
 * 跟枚举值域比对，任何一侧单独改动都会红掉。
 * <p>
 * 刻意不把这些字面量改成 {@code #{}} 参数：那要给 11 个 mapper 方法各加一对 from/to 状态入参，
 * CAS 语句会变成 {@code SET status = #{toStatus} WHERE status = #{fromStatus}}，读 SQL 看不出
 * 到底是哪条流转，状态机知识也被劈成 Java 和 SQL 两半，反而更容易错配。
 */
class MiningTaskStatusLiteralTest {

    private static final List<String> MAPPER_RESOURCES = List.of("mapper/pg/MiningTaskMapper.xml", "mapper/pg/MiningTaskRoundMapper.xml");
    /** 只认全大写 SQL 记号：LIKE 通配的 '%' 与 PG interval '1 millisecond' 都不是状态值，天然排除 */
    private static final Pattern STATUS_LITERAL = Pattern.compile("'([A-Z][A-Z_]*)'");

    @Test
    void shouldKeepEveryMapperStatusLiteralInsideEnumDomain() {
        Set<String> enumValues = enumValues();
        Set<String> xmlLiterals = collectMapperLiterals();
        assertTrue(enumValues.containsAll(xmlLiterals), "mapper XML 里出现了枚举值域之外的状态串：" + difference(xmlLiterals, enumValues) + "，枚举值域=" + enumValues + "。改状态值必须同时改 SQL，否则 CAS 会静默匹配不到行");
    }

    @Test
    void shouldWireEveryStatusValueIntoMapperSql() {
        Set<String> enumValues = enumValues();
        Set<String> xmlLiterals = collectMapperLiterals();
        assertTrue(xmlLiterals.containsAll(enumValues), "枚举里定义了 SQL 从未使用的状态：" + difference(enumValues, xmlLiterals) + "，SQL 实际用到=" + xmlLiterals + "。状态值域两侧已经不一致，确认哪个是对的");
    }

    private Set<String> enumValues() {
        return Arrays.stream(MiningTaskStatusEnum.values()).map(MiningTaskStatusEnum::getValue).collect(Collectors.toCollection(TreeSet::new));
    }

    private Set<String> collectMapperLiterals() {
        Set<String> literals = new TreeSet<>();
        for (String mapperResource : MAPPER_RESOURCES) {
            collectLiterals(mapperResource, literals);
        }
        return literals;
    }

    private void collectLiterals(String mapperResource, Set<String> literals) {
        try (InputStream inputStream = getClass().getClassLoader().getResourceAsStream(mapperResource)) {
            assertNotNull(inputStream, "缺少 mapper 资源文件 src/main/resources/" + mapperResource);
            String mapperSql = new String(inputStream.readAllBytes(), StandardCharsets.UTF_8);
            Matcher literalMatcher = STATUS_LITERAL.matcher(mapperSql);
            while (literalMatcher.find()) {
                literals.add(literalMatcher.group(1));
            }
        } catch (IOException e) {
            throw new IllegalStateException("读取 mapper 资源失败：" + mapperResource, e);
        }
    }

    private Set<String> difference(Set<String> left, Set<String> right) {
        Set<String> onlyLeft = new TreeSet<>(left);
        onlyLeft.removeAll(right);
        return onlyLeft;
    }
}
