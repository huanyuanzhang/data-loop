package com.deepway.adc.data.management.service.clip;

import com.deepway.adc.data.management.controller.admin.clip.vo.ClipFrameBackfillReqVO;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipFrameBackfillRespVO;
import com.deepway.adc.data.management.dal.dataobject.clip.ClipDO;
import com.deepway.adc.data.management.dal.redis.RedisKeyConstants;
import com.deepway.adc.data.management.enums.clip.ClipFrameBackfillResultEnum;
import com.deepway.adc.data.management.repository.clip.ClipBackfillRepository;
import com.deepway.adc.framework.tenant.core.util.TenantUtils;
import jakarta.annotation.Resource;
import org.junit.jupiter.api.MethodOrderer;
import org.junit.jupiter.api.Order;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestMethodOrder;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.support.EncodedResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.util.StringUtils;

import javax.sql.DataSource;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.sql.Connection;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * CLIP 帧索引真实链路集成验证：连 dev 库 + 真实 BOS，跑完不清场，数据留在 dm_clip_frame 里给人工复核。
 *
 * <p>两个用例按顺序跑：</p>
 * <ol>
 *   <li>{@link #saveOneRealClip()}：从 dm_clip 里捞一条真实 STANDARDIZED 记录，走消息链路 {@code saveClipFrames}
 *       下载 label_10hz/index.json 落库，再用 JdbcTemplate 绕过租户拦截器直接核对 tenant_id、帧数、帧号精度。</li>
 *   <li>{@link #backfillTwoClips()}：走管理后台刷数入口 {@code startBackfill(limit=2)}，等后台批次真正跑完，
 *       核对 latest.json 取版本这条路径通不通、行有没有落进去。</li>
 * </ol>
 *
 * <p>为什么这么配：</p>
 * <ul>
 *   <li>profile 必须走 ali-adc-dev：application.yaml 里的 {@code spring.profiles.active: local} 是个字面量属性，
 *       Nacos 的 dataId 用它拼成 {@code adc-data-management-local.yaml}，而那个 dataId 是空的；
 *       只加 {@code @ActiveProfiles} 改的是环境里的激活列表、改不掉这个属性值，所以两处都要写；</li>
 *   <li>必须起真实 Servlet 容器（RANDOM_PORT）：默认的 MOCK 环境里 DispatcherServlet 不初始化，
 *       EnableWebMvcConfiguration 的创建时机被推后，Feign 客户端反过来先拉起它，撞上 mvcResourceUrlProvider
 *       循环依赖，上下文起不来；MOCK 与 webEnvironment=NONE 两种都试过，只有真实容器能复现正式进程的创建顺序；</li>
 *   <li>只关服务注册不关注册中心客户端：本机实例不进 dev 服务列表被真实流量打到，但 Feign 与负载均衡仍需要
 *       DiscoveryClient（整个 discovery 关掉上下文同样起不来）；</li>
 *   <li>把 MQ 消费组改成本机专用组，本机实例不会从 dev 消费组里抢消息；</li>
 *   <li>日志文件重定向到用户目录，/app/logs 本机不可写。</li>
 * </ul>
 *
 * <p>建表不在仓库里落 DDL 文件：需要时把建表脚本放到仓库外，用
 * {@code -Dit.ddl.file=/tmp/dm_clip_frame.sql}（或环境变量 {@code IT_DDL_FILE}）传进来，本类会在表不存在时执行一次。</p>
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "spring.profiles.active=ali-adc-dev",
        "spring.cloud.nacos.discovery.register-enabled=false",
        "logging.file.name=${user.home}/logs/adc-data-management-it.log",
        "adc.data-lake.mq-consumer-group=CID-LOCAL-IT-CLIP-FRAME"
})
@ActiveProfiles("ali-adc-dev")
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
class ClipFrameRealChainIT {

    /** 游标取数一次捞几条，够挑出一条 clip_path 与 version 都齐的真实数据。 */
    private static final int PROBE_BATCH_SIZE = 20;
    /** 刷数用例默认只跑两条，验证链路而不是压测。 */
    private static final int DEFAULT_BACKFILL_LIMIT = 2;
    /** 本次刷数条数，默认两条，可用系统属性放大。 */
    private static final int BACKFILL_LIMIT = resolveBackfillLimit();
    /** 等后台批次抢锁的超时。 */
    private static final long LOCK_ACQUIRE_TIMEOUT_SECONDS = 30L;
    /** 等后台批次跑完的超时：两条各约 0.5s，给足冷启动余量。 */
    private static final long BACKFILL_TIMEOUT_SECONDS = 300L;

    /** 默认只跑两条验证链路；想多看一批结果分布时用 -Dit.backfill.limit=N（或环境变量 IT_BACKFILL_LIMIT）放大。 */
    private static int resolveBackfillLimit() {
        String override = System.getProperty("it.backfill.limit", System.getenv("IT_BACKFILL_LIMIT"));
        return StringUtils.hasText(override) ? Integer.parseInt(override.trim()) : DEFAULT_BACKFILL_LIMIT;
    }

    @Resource
    private ClipFrameService clipFrameService;
    @Resource
    private ClipFrameBackfillService clipFrameBackfillService;
    @Resource
    private ClipBackfillRepository clipBackfillRepository;
    @Resource
    private RedissonClient redissonClient;
    @Resource
    private JdbcTemplate jdbcTemplate;
    @Resource
    private DataSource dataSource;

    /** 消息链路：拿一条真实 dm_clip 数据下载 index.json 落库，跑完不删。 */
    @Test
    @Order(1)
    void saveOneRealClip() throws Exception {
        printEnvironment();
        createTableIfAbsent();
        assertTrue(tableExists(), "dm_clip_frame 不存在，先在 dev 库建表再跑");

        ClipDO clip = pickRealClip();
        System.out.println("[IT] 选中真实 CLIP，id=" + clip.getId() + ", clipNo=" + clip.getClipNo() + ", tenantId=" + clip.getTenantId() + ", version=" + clip.getStandardizationVersion() + ", clipPath=" + clip.getClipPath());

        // 消息链路进来时租户已由消费者设好，这里用真实 tenant_id 复现同一个上下文。
        TenantUtils.execute(clip.getTenantId(), () -> {
            clipFrameService.saveClipFrames(clip.getClipNo(), clip.getClipPath(), clip.getStandardizationVersion(), "it-save-one");
        });

        Map<String, Object> row = queryRow(clip.getClipNo());
        assertNotNull(row, "dm_clip_frame 没有写入行，检查表是否存在或落库逻辑");
        System.out.println("[IT] 落库结果，" + row);
        assertEquals(clip.getTenantId().longValue(), ((Number) row.get("tenant_id")).longValue(), "写入的 tenant_id 应与 dm_clip 源行一致");
        assertEquals("array", String.valueOf(row.get("frame_type")), "frame_ids 应是 JSONB 数组");
        long frameCount = ((Number) row.get("frame_len")).longValue();
        assertTrue(frameCount > 0, "帧号列表不应为空，实际=" + frameCount);
        System.out.println("[IT] 消息链路跑通，帧数=" + frameCount + ", 首帧=" + row.get("first_frame") + ", 末帧=" + row.get("last_frame") + ", jsonb字节=" + row.get("frame_bytes"));

        // 同一条再跑一次走覆盖分支：行数仍为 1、主键不变才算幂等。
        Long firstId = ((Number) row.get("id")).longValue();
        TenantUtils.execute(clip.getTenantId(), () -> {
            clipFrameService.saveClipFrames(clip.getClipNo(), clip.getClipPath(), clip.getStandardizationVersion(), "it-save-twice");
        });
        List<Map<String, Object>> rows = jdbcTemplate.queryForList("SELECT id FROM dm_clip_frame WHERE clip_no = ? AND tenant_id = ?", clip.getClipNo(), clip.getTenantId());
        assertEquals(1, rows.size(), "重复写入应覆盖同一行，实际行数=" + rows.size());
        assertEquals(firstId.longValue(), ((Number) rows.get(0).get("id")).longValue(), "覆盖写入不应换主键");
        System.out.println("[IT] 覆盖写入幂等通过，id 仍为 " + firstId);
    }

    /** 刷数链路：管理后台入口跑两条，验证 latest.json 取版本 + 游标取数 + 按租户切上下文。 */
    @Test
    @Order(2)
    void backfillTwoClips() throws Exception {
        assertTrue(tableExists(), "dm_clip_frame 不存在，先建表再跑");

        long before = jdbcTemplate.queryForObject("SELECT count(*) FROM dm_clip_frame", Long.class);
        ClipFrameBackfillReqVO reqVO = new ClipFrameBackfillReqVO();
        reqVO.setLimit(BACKFILL_LIMIT);
        reqVO.setConcurrency(2);
        ClipFrameBackfillRespVO respVO = clipFrameBackfillService.startBackfill(reqVO);
        System.out.println("[IT] 刷数回执，" + respVO);
        assertTrue(respVO.getStarted(), "刷数应启动成功，实际回执=" + respVO.getMessage());
        assertEquals(BACKFILL_LIMIT, respVO.getLimit().intValue());

        awaitBackfillFinished();

        long after = jdbcTemplate.queryForObject("SELECT count(*) FROM dm_clip_frame", Long.class);
        System.out.println("[IT] 刷数前后行数，before=" + before + ", after=" + after);
        assertTrue(after >= before, "刷数不应减少行数");
        List<Map<String, Object>> sample = jdbcTemplate.queryForList("SELECT tenant_id, clip_no, standardization_version, jsonb_array_length(frame_ids) AS frame_len FROM dm_clip_frame ORDER BY id LIMIT 10");
        System.out.println("[IT] 刷数后表内样本，" + sample);
        assertFalse(sample.isEmpty(), "刷数后表里应有数据");
        sample.forEach(row -> assertTrue(((Number) row.get("frame_len")).longValue() > 0, "每条都应有帧号，异常行=" + row));
    }

    /** 打印连的是哪个库、BOS 桶配置在不在，出问题先看这里。 */
    private void printEnvironment() throws Exception {
        try (Connection connection = dataSource.getConnection()) {
            String url = connection.getMetaData().getURL();
            System.out.println("[IT] 数据源=" + url.replaceAll("password=[^&]*", "password=***") + ", 产品=" + connection.getMetaData().getDatabaseProductName());
        }
        Long standardized = TenantUtils.executeIgnore(() -> {
            return clipBackfillRepository.countStandardized();
        });
        System.out.println("[IT] dm_clip 中 process_status=STANDARDIZED 的总数=" + standardized);
        Long existing = tableExists() ? jdbcTemplate.queryForObject("SELECT count(*) FROM dm_clip_frame", Long.class) : -1L;
        System.out.println("[IT] dm_clip_frame 现有行数=" + existing);
        // 放全量前要先知道的两件事：租户是否只有一个（决定按行切租户这条路径有没有真被覆盖）、clip_no 是否有重复（决定要不要去重）。
        System.out.println("[IT] STANDARDIZED 按租户分布=" + jdbcTemplate.queryForList("SELECT tenant_id, count(*) AS cnt FROM dm_clip WHERE process_status = 'STANDARDIZED' AND deleted = 0 GROUP BY tenant_id ORDER BY tenant_id"));
        System.out.println("[IT] STANDARDIZED 去重后 clip_no 数=" + jdbcTemplate.queryForObject("SELECT count(DISTINCT clip_no) FROM dm_clip WHERE process_status = 'STANDARDIZED' AND deleted = 0", Long.class) + ", clip_path 为空的行数=" + jdbcTemplate.queryForObject("SELECT count(*) FROM dm_clip WHERE process_status = 'STANDARDIZED' AND deleted = 0 AND (clip_path IS NULL OR clip_path = '')", Long.class) + ", standardization_version 为空的行数=" + jdbcTemplate.queryForObject("SELECT count(*) FROM dm_clip WHERE process_status = 'STANDARDIZED' AND deleted = 0 AND (standardization_version IS NULL OR standardization_version = '')", Long.class));
    }

    /** 挑一条 clip_path 与 standardization_version 都齐全的真实数据。 */
    private ClipDO pickRealClip() {
        List<ClipDO> clips = TenantUtils.executeIgnore(() -> {
            return clipBackfillRepository.selectStandardizedCursor(0L, PROBE_BATCH_SIZE);
        });
        assertFalse(clips.isEmpty(), "dm_clip 里没有 STANDARDIZED 数据，无法验证");
        return clips.stream().filter(clip -> clip.getTenantId() != null && StringUtils.hasText(clip.getClipNo()) && StringUtils.hasText(clip.getClipPath()) && StringUtils.hasText(clip.getStandardizationVersion())).findFirst().orElseThrow(() -> new IllegalStateException("前 " + PROBE_BATCH_SIZE + " 条里没有 tenant_id/clip_no/clip_path/version 都齐全的数据，实际=" + clips));
    }

    /** 绕过 MyBatis 与租户拦截器直接核对物理列，包括 JSONB 的类型、长度与首末帧号。 */
    private Map<String, Object> queryRow(String clipNo) {
        List<Map<String, Object>> rows = jdbcTemplate.queryForList("SELECT id, tenant_id, clip_no, standardization_version, jsonb_typeof(frame_ids) AS frame_type, jsonb_array_length(frame_ids) AS frame_len, pg_column_size(frame_ids) AS frame_bytes, frame_ids->>0 AS first_frame, frame_ids->>(jsonb_array_length(frame_ids) - 1) AS last_frame, creator, updater FROM dm_clip_frame WHERE clip_no = ?", clipNo);
        return rows.isEmpty() ? null : rows.get(0);
    }

    private boolean tableExists() {
        Integer count = jdbcTemplate.queryForObject("SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'dm_clip_frame'", Integer.class);
        return count != null && count > 0;
    }

    /** 表不存在且显式传了仓库外的 DDL 文件时，执行一次建表；不传就交给用例断言报出来。 */
    private void createTableIfAbsent() throws Exception {
        String ddlFile = System.getProperty("it.ddl.file", System.getenv("IT_DDL_FILE"));
        if (tableExists() || !StringUtils.hasText(ddlFile)) {
            return;
        }
        System.out.println("[IT] dm_clip_frame 不存在，执行仓库外脚本建表：" + ddlFile);
        EncodedResource resource = new EncodedResource(new FileSystemResource(Path.of(ddlFile)), StandardCharsets.UTF_8);
        try (Connection connection = dataSource.getConnection()) {
            ScriptUtils.executeSqlScript(connection, resource);
        }
        assertTrue(tableExists(), "执行 DDL 后表仍不存在，检查脚本");
    }

    /** 先等后台批次抢到锁，再等它释放，确认这一批真的跑完而不是刚提交就返回。 */
    private void awaitBackfillFinished() throws Exception {
        RLock lock = redissonClient.getLock(RedisKeyConstants.LOCK_CLIP_FRAME_BACKFILL);
        long deadline = System.currentTimeMillis() + TimeUnit.SECONDS.toMillis(LOCK_ACQUIRE_TIMEOUT_SECONDS);
        while (!lock.isLocked() && System.currentTimeMillis() < deadline) {
            TimeUnit.MILLISECONDS.sleep(200L);
        }
        assertTrue(lock.isLocked(), "后台批次没有抢到刷数锁，检查 clipFrameBackfillExecutor 是否真的执行了任务");
        long runDeadline = System.currentTimeMillis() + TimeUnit.SECONDS.toMillis(BACKFILL_TIMEOUT_SECONDS);
        while (lock.isLocked() && System.currentTimeMillis() < runDeadline) {
            TimeUnit.MILLISECONDS.sleep(500L);
        }
        assertFalse(lock.isLocked(), "刷数批次在 " + BACKFILL_TIMEOUT_SECONDS + "s 内没跑完");
        System.out.println("[IT] 刷数批次已结束");
    }

    /** 结果枚举只用来确认刷数用例覆盖到了预期分支，避免枚举被改名后用例静默失去意义。 */
    @Test
    @Order(3)
    void resultEnumCoversExpectedBranches() {
        assertNotNull(ClipFrameBackfillResultEnum.SAVED.getResult());
        assertNotNull(ClipFrameBackfillResultEnum.SAVED_BY_FALLBACK.getResult());
        assertTrue(ClipFrameBackfillResultEnum.values().length >= 9, "结果枚举应覆盖全部跳过分支，实际=" + ClipFrameBackfillResultEnum.values().length);
    }
}
