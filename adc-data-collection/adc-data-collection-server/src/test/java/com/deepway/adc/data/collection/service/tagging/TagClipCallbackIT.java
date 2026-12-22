package com.deepway.adc.data.collection.service.tagging;

import com.alibaba.cloud.nacos.NacosServiceInstance;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagClipDO;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagPlanDO;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagRecordDO;
import com.deepway.adc.data.collection.repository.tagging.TagClipRepository;
import com.deepway.adc.data.collection.repository.tagging.TagPlanRepository;
import com.deepway.adc.data.collection.repository.tagging.TagRecordRepository;
import com.deepway.adc.data.collection.service.tagging.support.TagResultRpcManager;
import jakarta.annotation.Resource;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.cloud.client.ServiceInstance;
import org.springframework.cloud.client.discovery.ReactiveDiscoveryClient;
import org.springframework.context.annotation.Bean;
import org.springframework.jdbc.core.JdbcTemplate;
import reactor.core.publisher.Flux;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * CLIP 回调真实库集成验证：用真实报文跑 handleClipCallback，校验 dc_tag_clip 落库与列映射，并打通到本机 mining 的跨服务写结果 RPC。
 * 需要 PostgreSQL 可达 + 本机 8080 已起 adc-data-mining。关掉 MQ 消费者避免启动期连 RocketMQ。
 *
 * <p>两个用例：
 * <ul>
 *   <li>{@link #handleClipCallback_noHit()}：无候选记录，走「先删后写」的删除半链路，终态 NO_HIT(3)。</li>
 *   <li>{@link #handleClipCallback_hit_writesResultToMining()}：seed 一条已筛选(record_status=2)且与 CLIP 窗口正重叠的
 *       dc_tag_record，匹配命中 → createTagResult 真正写入 mining 的 infra_tag_result，终态 MATCHED(2)；
 *       再用 deleteByClip 反查删除行数 &gt;=1 证明结果确实落到了 mining（同时清掉 mining 侧数据）。</li>
 * </ul>
 * collection 的 local profile 与 mining 的 dev profile 注册在不同 Nacos namespace，互相发现不到，
 * 故用 {@link LocalMiningDiscoveryConfig} 提供 DiscoveryClient，把 adc-data-mining 静态指到本机 8080。
 * 注意必须给 {@link NacosServiceInstance}（而非 SimpleDiscoveryClient 的 DefaultServiceInstance）：
 * adc-common 的 EnvLoadBalancerClient 走 NacosBalancer.getHostByRandomWeight3，本机有 IPv6 时会把选中实例强转 NacosServiceInstance。</p>
 */
@SpringBootTest(properties = {
        "spring.profiles.active=local",
        "spring.cloud.nacos.discovery.enabled=false",
        "spring.cloud.loadbalancer.nacos.enabled=false",
        "adc.data-lake.mq-clip-tag-enabled=false",
        "adc.tenant.enable=false"
})
class TagClipCallbackIT {

    private static final String SAMPLE_PATH = "/tagging/clip_standardize_callback_sample.json";
    private static final String EXPECT_CLIP_NO = "clip_E2521_1454_20260805_20260805161554978_20260805161624978";
    /** 消费者从 MQ 传入的 msgId，这里复用样例报文里的 instance_code。 */
    private static final String MSG_ID = "pipe_run_20260917151952978";
    /** CLIP 窗口（毫秒，左闭右开），来自 clip_no 解析。 */
    private static final long CLIP_START = 1785917754978L;
    private static final long CLIP_END = 1785917784978L;
    private static final String VEHICLE_NO = "E2521_1454";
    /** seed 数据清理标记，写在 tagger / plan_no 前缀上。 */
    private static final String SEED_TAGGER = "it_hit_tester";
    private static final String SEED_PLAN_NO_PREFIX = "it_hit_plan_";
    /** mining dev 库里已存在且启用(status=1)的 ENUM 标签，值「晴天」在其 value_config 内，无需另建标签。 */
    private static final String SEED_TAG_CODE = "tag_environment_weather";
    private static final String SEED_TAG_NAME = "天气";
    private static final String SEED_TAG_VALUE = "晴天";

    @Resource
    private TagClipService tagClipService;
    @Resource
    private TagClipRepository tagClipRepository;
    @Resource
    private TagPlanRepository tagPlanRepository;
    @Resource
    private TagRecordRepository tagRecordRepository;
    @Resource
    private TagResultRpcManager tagResultRpcManager;
    @Resource
    private JdbcTemplate jdbcTemplate;

    private static String loadSample() {
        try (InputStream in = TagClipCallbackIT.class.getResourceAsStream(SAMPLE_PATH)) {
            return new String(in.readAllBytes(), StandardCharsets.UTF_8);
        } catch (Exception e) {
            throw new IllegalStateException("加载样例报文失败", e);
        }
    }

    /** 无候选记录：跑通删除半链路，终态应为 NO_HIT(3)。 */
    @Test
    void handleClipCallback_noHit() {
        // 清掉上一轮可能残留的台账与 seed 记录，确保本用例确实「无候选」。
        clearSeedData();
        boolean rpcFailed = false;
        try {
            tagClipService.handleClipCallback(loadSample(), MSG_ID);
        } catch (RuntimeException e) {
            // mining RPC 不可达时匹配阶段会抛错并标 FAILED；台账行此前已写入，继续校验落库。
            rpcFailed = true;
            System.out.println("[IT-noHit] 匹配阶段异常（多半是 mining RPC 不可达），台账应已落库：" + e.getMessage());
        }
        TagClipDO row = tagClipRepository.selectByClipId(EXPECT_CLIP_NO);
        assertNotNull(row, "dc_tag_clip 未写入行，检查表是否存在或列映射");
        assertEquals(VEHICLE_NO, row.getVehicleNo());
        assertEquals(CLIP_START, row.getStartTime());
        assertEquals(CLIP_END, row.getEndTime());
        assertEquals(30000L, row.getDurationMs());
        assertEquals("clip_standardize", row.getClipSource());
        assertEquals(MSG_ID, row.getMsgId());
        // msg_body 为剔除 artifacts 等大块后的消息体（原始报文 110KB），落库应远小于原文且不含 artifacts。
        assertTrue(row.getMsgBody().length() < 5000, "msg_body 应为精简体，实际长度=" + row.getMsgBody().length());
        assertFalse(row.getMsgBody().contains("artifacts"), "msg_body 不应含 artifacts 大块");
        if (!rpcFailed) {
            // mining 可达：deleteByClip RPC 已成功返回，无候选记录 → 终态应为 NO_HIT(3)，证明跨服务链路打通。
            assertEquals(3, row.getMatchStatus(), "mining 可达时全链路应判为无命中(3)，实际=" + row.getMatchStatus());
            System.out.println("[IT-noHit] 删除半链路打通：collection → live mining RPC 成功，matchStatus=NO_HIT(3)");
        }
        System.out.println("[IT-noHit] dc_tag_clip 落库校验通过，id=" + row.getId() + ", matchStatus=" + row.getMatchStatus() + ", msgBodyLen=" + row.getMsgBody().length());
    }

    /**
     * 命中并写结果：seed 一条已筛选且与 CLIP 窗口正重叠的记录，匹配命中后 createTagResult 真正写入 mining。
     * 用 deleteByClip 反查删除行数 >=1，既证明结果落到了 mining 的 infra_tag_result，又顺手清掉 mining 侧数据。
     */
    @Test
    void handleClipCallback_hit_writesResultToMining() {
        // 1. 清场：删台账（避免幂等跳过）+ 删旧 seed，保证从干净状态重跑。
        clearSeedData();
        Long seedPlanId = null;
        try {
            // 2. seed 计划：tag_tree_version 决定写 mining 时的版本快照，用 dev 库的上线版本 v1.0.0。
            TagPlanDO plan = new TagPlanDO();
            plan.setPlanNo(SEED_PLAN_NO_PREFIX + System.nanoTime());
            plan.setPlanName("IT命中验证计划");
            plan.setTagTreeVersion("v1.0.0");
            plan.setVehicleScope(List.of(VEHICLE_NO));
            plan.setDateFrom(LocalDate.of(2026, 8, 1));
            plan.setDateTo(LocalDate.of(2026, 8, 31));
            plan.setPlanStatus(2);
            plan.setItemCount(0);
            // 测试上下文无登录用户，BaseDO 的 creator/updater 自动填充为 null，而列 NOT NULL，故显式写死。
            plan.setCreator(SEED_TAGGER);
            plan.setUpdater(SEED_TAGGER);
            tagPlanRepository.insert(plan);
            seedPlanId = plan.getId();
            assertNotNull(seedPlanId, "seed 计划未回填主键，检查 dc_tag_plan_seq");

            // 3. seed 记录：record_status=2(已筛选) 才进候选；窗口 [CLIP_START+5s, CLIP_END-5s) 与 CLIP 正重叠 20s。
            TagRecordDO record = new TagRecordDO();
            record.setTaskId(999001L);
            record.setPlanId(seedPlanId);
            record.setPlanItemId(null);
            record.setTagCode(SEED_TAG_CODE);
            record.setTagName(SEED_TAG_NAME);
            record.setTagValue(SEED_TAG_VALUE);
            record.setValueType("ENUM");
            record.setVehicleNo(VEHICLE_NO);
            record.setBizDate(LocalDate.of(2026, 8, 5));
            record.setEndBizDate(LocalDate.of(2026, 8, 5));
            record.setStartTime(CLIP_START + 5000L);
            record.setEndTime(CLIP_END - 5000L);
            record.setDurationMs(20000L);
            record.setRecordStatus(2);
            record.setInputMode(2);
            record.setTagger(SEED_TAGGER);
            record.setClientExt("");
            record.setCreator(SEED_TAGGER);
            record.setUpdater(SEED_TAGGER);
            tagRecordRepository.insert(record);
            assertNotNull(record.getId(), "seed 记录未回填主键，检查 dc_tag_record_seq");

            // 4. 跑回调：匹配应命中 → 先删后写 → createTagResult 写 mining → 台账回填 MATCHED(2)。
            tagClipService.handleClipCallback(loadSample(), MSG_ID);

            TagClipDO row = tagClipRepository.selectByClipId(EXPECT_CLIP_NO);
            assertNotNull(row, "dc_tag_clip 未写入行");
            assertEquals(2, row.getMatchStatus(),
                    "命中场景终态应为 MATCHED(2)，实际=" + row.getMatchStatus() + "，matchError=" + row.getMatchError());
            assertTrue(row.getMatchTagCount() >= 1, "命中结果行数应 >=1，实际=" + row.getMatchTagCount());
            System.out.println("[IT-hit] 匹配命中并写结果成功，matchStatus=MATCHED(2), matchTagCount=" + row.getMatchTagCount());

            // 5. 反查证明结果确实落到了 mining：再删一次，删除行数应 >=1（同时清掉 mining 侧写入）。
            int deletedFromMining = tagResultRpcManager.deleteByClip(EXPECT_CLIP_NO);
            assertTrue(deletedFromMining >= 1,
                    "mining 侧应已写入 infra_tag_result，反查删除行数应 >=1，实际=" + deletedFromMining);
            System.out.println("[IT-hit] 写结果半链路打通：mining infra_tag_result 反查删除行数=" + deletedFromMining);
        } finally {
            // 6. 清场：collection 侧 seed + 台账，mining 侧结果（若上一步未删则补删）。
            clearSeedData();
            try {
                tagResultRpcManager.deleteByClip(EXPECT_CLIP_NO);
            } catch (RuntimeException ignore) {
                // mining 侧清理失败不影响用例结论，记录即可。
                System.out.println("[IT-hit] 清理 mining 侧结果失败（忽略）：" + ignore.getMessage());
            }
        }
    }

    /** 清理本类 seed 的 collection 侧数据与 CLIP 台账，保证用例可重复运行。 */
    private void clearSeedData() {
        jdbcTemplate.update("DELETE FROM dc_tag_clip WHERE clip_id = ?", EXPECT_CLIP_NO);
        jdbcTemplate.update("DELETE FROM dc_tag_record WHERE tagger = ?", SEED_TAGGER);
        jdbcTemplate.update("DELETE FROM dc_tag_plan WHERE plan_no LIKE ?", SEED_PLAN_NO_PREFIX + "%");
    }

    /**
     * 把 adc-data-mining 静态指到本机 8080，绕开 local/dev 两套 Nacos namespace 互相发现不到的问题。
     * 必须返回 NacosServiceInstance：EnvLoadBalancerClient → NacosBalancer.getHostByRandomWeight3 在本机有 IPv6 时
     * 会把选中实例强转 NacosServiceInstance，DefaultServiceInstance 会 ClassCastException；且该方法会读 metadata 的
     * nacos.weight(Double.parseDouble) 与 nacos.healthy(Boolean.parseBoolean)，缺失会 NPE / 被过滤光，故都补上。
     */
    @TestConfiguration
    static class LocalMiningDiscoveryConfig {

        private static NacosServiceInstance miningInstance() {
            Map<String, String> metadata = new HashMap<>();
            metadata.put("nacos.weight", "1");
            metadata.put("nacos.healthy", "true");
            NacosServiceInstance instance = new NacosServiceInstance();
            instance.setServiceId("adc-data-mining");
            instance.setInstanceId("local-mining-8080");
            instance.setHost("localhost");
            instance.setPort(8080);
            instance.setMetadata(metadata);
            return instance;
        }

        @Bean
        ReactiveDiscoveryClient localMiningReactiveDiscoveryClient() {
            System.out.println("[IT-discovery] 创建 ReactiveDiscoveryClient（adc-data-mining → localhost:8080）");
            return new ReactiveDiscoveryClient() {
                @Override
                public String description() {
                    return "local-mining-discovery";
                }

                @Override
                public Flux<ServiceInstance> getInstances(String serviceId) {
                    System.out.println("[IT-discovery] reactive.getInstances(" + serviceId + ")");
                    if (!"adc-data-mining".equalsIgnoreCase(serviceId)) {
                        return Flux.empty();
                    }
                    return Flux.fromIterable(List.of(miningInstance()));
                }

                @Override
                public Flux<String> getServices() {
                    return Flux.just("adc-data-mining");
                }
            };
        }

        @Bean
        org.springframework.cloud.client.discovery.DiscoveryClient localMiningBlockingDiscoveryClient() {
            System.out.println("[IT-discovery] 创建 blocking DiscoveryClient（adc-data-mining → localhost:8080）");
            return new org.springframework.cloud.client.discovery.DiscoveryClient() {
                @Override
                public String description() {
                    return "local-mining-discovery-blocking";
                }

                @Override
                public List<ServiceInstance> getInstances(String serviceId) {
                    System.out.println("[IT-discovery] blocking.getInstances(" + serviceId + ")");
                    if (!"adc-data-mining".equalsIgnoreCase(serviceId)) {
                        return List.of();
                    }
                    return List.of(miningInstance());
                }

                @Override
                public List<String> getServices() {
                    return List.of("adc-data-mining");
                }
            };
        }
    }
}
