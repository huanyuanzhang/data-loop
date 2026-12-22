package com.deepway.adc.datamini.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * 挖掘任务配置（dataclip.mining-task）
 * <p>
 * 对齐设计文档九章配置草案；Q8：{@code max-pages} / {@code max-concurrent-tasks} 一期默认
 * 置 null 不启用（作为后续保护开关）；Q2：dingtalk 整块为预留（一期不实现）。
 */
@Data
@Component
@ConfigurationProperties(prefix = "dataclip.mining-task")
public class MiningTaskProperties {

    /** 每页挖掘条数（对齐引擎 PageReqVO 的 @Max(1000) 上限） */
    private int pageSize = 1000;

    /** 单轮页数硬上限，一期不启用（Q8）；启用时超限置 FAILED + 告警 */
    private Integer maxPages = null;

    /** 全局同时 RUNNING 任务数上限（派发端限流，C15/D8）；一期不启用（Q8） */
    private Integer maxConcurrentTasks = null;

    /** 业务层可重试次数 */
    private int maxRetry = 3;

    /** 轮次心跳超时（毫秒，默认 10 分钟），超时被看护回收（C11） */
    private long staleTimeout = 600_000;

    /** 轮次行 increment_preview 上限条数（C8） */
    private int incrementPreviewSize = 1000;

    /** 挖掘链路的查询资源隔离（C15） */
    private Query query = new Query();

    /** 收尾时是否对结果表 COUNT(*) 校准 total_hit_count（4.3 / H7）；Q14 已定：默认不严格 */
    private boolean strictCountOnFinish = false;

    /** 派发调度器配置 */
    private Scheduler scheduler = new Scheduler();

    /** MQ 配置 */
    private Mq mq = new Mq();

    /** 创建人（C12 / Q3：一期服务端写死固定值，可配置，不入参） */
    private String creator = "system";

    /** 任务完成钉钉工作通知（Q2 已接入；凭据走环境变量/配置中心，H24） */
    private DingTalk dingtalk = new DingTalk();

    /**
     * 查询资源隔离（C15 / H8）：独立超时 + 独立熔断器，避免离线任务污染在线可用性
     */
    @Data
    public static class Query {

        /** 独立超时：远大于在线的 global-timeout-ms(5000) */
        private long timeoutMs = 60_000;

        /** 独立熔断器实例（按 sourceName + ":mining" 注册） */
        private boolean isolatedCircuitBreaker = true;

        /** 挖掘专用熔断阀值（在线默认仅 5，对重查询太敏感） */
        private int failureThreshold = 20;
    }

    /**
     * 派发调度器配置（4.1.1）
     */
    @Data
    public static class Scheduler {

        /** 派发调度器开关 */
        private boolean enabled = true;

        /** 扫描间隔（毫秒，@Scheduled fixedDelay） */
        private long fixedDelay = 5_000;

        /** 每轮最多派发任务数（实际取 min(batch-size, 剩余并发额度)） */
        private int batchSize = 5;

        /** 派发失败次数上限，超过置 FAILED（C11） */
        private int maxDispatchFail = 3;

        /** 自行 tryLock 的锁 key（切面不覆盖本包，H4） */
        private String lockKey = "lock:scheduled:mining-task-dispatch";

        /** 相对时间任务每日自动续跑开关（默认开启；cron 每日 02:00） */
        private boolean dailyRerunEnabled = true;

        /** 相对时间任务每日自动续跑 cron 表达式（默认每日 02:00） */
        private String dailyRerunCron = "0 0 2 * * ?";

        /** 每日自动续跑单次扫描上限（防御值，防止超大库单次扫描过重） */
        private int dailyRerunLimit = 1000;
    }

    /**
     * MQ 配置（5.2，命名暂无公司规范，暂用本方案拟定名）
     */
    @Data
    public static class Mq {

        /** Topic */
        private String topic = "adc-data-mining-task";

        /** Tag */
        private String tag = "task-execute";

        /** 消费组 */
        private String consumerGroup = "mining-task-executor-group";

        /** 消费线程数：与 max-concurrent-tasks 无关，只需 ≥ 并行任务数（5.3） */
        private int consumeThreadNum = 4;
    }

    /**
     * 钉钉工作通知（Q2；发送方式对齐 collection 服务 DingTalkNotifyService：
     * access_token 缓存 Redis + oapi asyncsend_v2 工作通知）；凭据走环境变量/配置中心，H24
     */
    @Data
    public static class DingTalk {

        /** 任务完成通知总开关 */
        private boolean enabled = false;

        private String webhook = "";

        private String secret = "";

        /** 通知内容中「本轮新增预览」的 clipNo 条数上限 */
        private int previewSize = 20;

        /** 钉钉新版服务端 API 基地址（获取 access_token） */
        private String baseUrl = "https://api.dingtalk.com";

        /** 钉钉旧版服务端 API 基地址（发送工作通知） */
        private String oapiBaseUrl = "https://oapi.dingtalk.com";

        /** 应用 AppKey */
        private String appKey = "";

        /** 应用 AppSecret */
        private String appSecret = "";

        /** 应用 AgentId，发送工作通知必传 */
        private Long agentId;
    }
}
