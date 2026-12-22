package com.deepway.adc.datamini.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

import java.util.List;

/**
 * Tagger 管理服务配置（dataclip.tagger-management）
 * <p>
 * 对齐设计文档 §4.5 / §8.1：攒批阈值 N 即实例行 batch_size（创建时按全局默认填入），
 * 等待窗口 T 为全局系统参数实时读取、不落行；dispatch_timeout_sec 创建行时从全局默认落定。
 */
@Data
@Component
@ConfigurationProperties(prefix = "dataclip.tagger-management")
public class TaggerProperties {

    /** 攒批阈值 N 默认值（clip 数达 N 即触发；对齐平台单批上限约 1000 的约束，默认取小值） */
    private int defaultBatchSize = 50;

    /** 攒批等待窗口 T（秒）：最早一条归入缺口等待超过 T 即触发；全局参数实时读取，不落行 */
    private int microBatchWindowSec = 30;

    /** 发起后等待回调的超时阈值（秒），创建实例行时落定到行上 */
    private int dispatchTimeoutSec = 600;

    /** 审计留痕操作人兜底值（登录态缺失时使用，对齐 mining-task creator 约定） */
    private String creator = "system";

    /** 攒批触发扫描器配置（超时 T 兜底触发） */
    private AccumulationScheduler accumulationScheduler = new AccumulationScheduler();

    /** run 超时巡检配置（§5.3 回调丢失兜底） */
    private PatrolScheduler patrolScheduler = new PatrolScheduler();

    /** 无 run_ref 发起异常巡检配置 */
    private DispatchRecovery dispatchRecovery = new DispatchRecovery();

    /** MQ 配置（ClipCreated 消费 + 平台回调消费） */
    private Mq mq = new Mq();

    /** 等待本地依赖满足的可靠事件重处理配置 */
    private PendingEvent pendingEvent = new PendingEvent();

    /** 补扫作业发起调度配置（D-04 游标推进 + D-08 统一入口限速） */
    private BackfillScheduler backfillScheduler = new BackfillScheduler();

    /** 统一失败重跑调度配置（RETRY 调度轮接管 FAILED 域 + 超时，默认 30 分钟） */
    private RetryScheduler retryScheduler = new RetryScheduler();

    /** 回调失败监控告警配置（doc/tagger-error-notice-design.md） */
    private ErrorNotice errorNotice = new ErrorNotice();

    /** 流水线平台对接配置（真实 HTTP 发起，客户端见 HttpPipelinePlatformClient） */
    private Platform platform = new Platform();

    /** 缺口条件导入配置（按 dm_clip 条件批量导入 gap，同步执行带 clip 数上限） */
    private GapImport gapImport = new GapImport();

    @Data
    public static class AccumulationScheduler {

        /** 攒批超时触发扫描器开关 */
        private boolean enabled = true;

        /** 扫描间隔（毫秒，@Scheduled fixedDelay） */
        private long fixedDelay = 5_000;
    }

    @Data
    public static class PatrolScheduler {

        /** run 超时巡检开关 */
        private boolean enabled = true;

        /** 巡检间隔（毫秒，@Scheduled fixedDelay） */
        private long fixedDelay = 60_000;

        /** 单轮巡检 run 数上限 */
        private int batchSize = 100;
    }

    @Data
    public static class DispatchRecovery {

        private boolean enabled = true;
        private long fixedDelay = 60_000;
        private int timeoutSec = 60;
        private int batchSize = 100;
    }

    @Data
    public static class Mq {

        /** ClipCreated 消费开关（topic 未创建 / 本地无 MQ 时置 false 保证应用可启动） */
        private boolean clipCreatedEnabled = true;

        /** ClipCreated Topic */
        private String clipCreatedTopic = "adc-data-mining-tag-clip-created";

        /** ClipCreated Tag */
        private String clipCreatedTag = "clip-created";

        /** ClipCreated 消费组 */
        private String clipCreatedConsumerGroup = "tagger-clip-created-consumer-group";

        /** 平台回调消费开关 */
        private boolean callbackEnabled = true;

        /** 平台回调 Topic */
        private String callbackTopic = "adc-data-mining-tag-pipeline-callback";

        /** 平台回调 Tag */
        private String callbackTag = "pipeline-callback";

        /** 平台回调消费组 */
        private String callbackConsumerGroup = "tagger-pipeline-callback-consumer-group";

        /** 消费线程数 */
        private int consumeThreadNum = 4;
    }

    @Data
    public static class PendingEvent {

        /** 重处理调度开关 */
        private boolean enabled = true;

        /** 重处理扫描间隔（毫秒） */
        private long fixedDelay = 30_000;

        /** 每轮处理上限 */
        private int batchSize = 100;

        /** 处理租约（秒） */
        private int leaseSeconds = 60;

        /** 重试间隔（秒） */
        private int retryDelaySeconds = 30;

        /** 等待 run 关联或 clip 落库的最长时间（秒） */
        private int waitWindowSeconds = 86_400;
    }

    @Data
    public static class BackfillScheduler {

        /** 补扫发起调度开关 */
        private boolean enabled = true;

        /** 扫描间隔（毫秒，@Scheduled fixedDelay；默认 10 分钟，D-08 统一入口限速） */
        private long fixedDelay = 600_000;

        /** 单轮参与推进的 RUNNING 作业行上限（按等待时长排序，最长等待优先，D-08） */
        private int maxRunningJobs = 20;

        /** 单轮全局发起页数上限（统一入口请求速率，D-08 补扫仅按速率限速） */
        private int globalPagesPerCycle = 50;

        /** 单作业单轮发起页数子预算默认值（task.rate_limit 为空时取此，D-08 任务子预算） */
        private int defaultTaskPagesPerCycle = 5;
    }

    @Data
    public static class RetryScheduler {

        /** 统一失败重跑调度开关 */
        private boolean enabled = true;

        /** 扫描间隔（毫秒，默认 30 分钟；@Scheduled fixedDelay） */
        private long fixedDelay = 1_800_000;

        /** 单 tagger 单轮 FAILED 认领行数上限（超限行留待下轮，直至人工处理） */
        private int maxFailedPerTaggerPerCycle = 50;

        /** 单项重试停止阈值：status.fail_count 达到该值的 FAILED 行不再被调度轮选中，转人工处理 */
        private int maxRetriesPerEntity = 3;
    }

    @Data
    public static class ErrorNotice {

        /** 失败监控告警开关 */
        private boolean enabled = true;

        /** 扫描间隔（毫秒，@Scheduled fixedDelay；默认 10 分钟） */
        private long fixedDelay = 300_000;

        /** 统计窗口（秒，默认 fixedDelay + 60s 抖动余量；无状态滚动窗口） */
        private int windowSec = 360;

        /** 窗口失败总数达该值判平台级故障（只升级文案，不抑制发送） */
        private int platformFailThreshold = 20;

        /** 连续 N 轮窗口均有失败升级持续故障 */
        private int continuousRounds = 3;

        /** 钉钉群自定义机器人 webhook（含 access_token）；未配置则降级 ERROR 日志 */
        private String webhook;

        /** 机器人安全设置加签密钥（SEC 开头）；未配置则降级 ERROR 日志 */
        private String secret;

        /** 到达记录保留天数（0 = 不清理） */
        private int retentionDays = 10;

        /** 单轮保留期清理行数上限 */
        private int cleanupBatchSize = 1000;
    }

    @Data
    public static class Platform {

        /** 平台网关基础地址（必填），如 https://adc-gw-test.deepway-inc.com */
        private String baseUrl;

        /** 发起 run 的路径模板（{pipelineId} 占位，须与平台契约一致） */
        private String dispatchPathTemplate = "/pipeline/api/v1/pipelines/{pipelineId}/runs/parameters";

        /** 发起请求 operator 字段（调用人或系统标识，便于平台审计） */
        private String operator = "system";

        /** 发起请求 source 字段（调用来源标识） */
        private String source = "adc-data-mining";

        /** HTTP 连接超时（毫秒） */
        private int connectTimeoutMs = 5_000;

        /** HTTP 读超时（毫秒） */
        private int readTimeoutMs = 10_000;

        /** 平台侧已知流水线元信息（F2 只读同步，供绑定管理选择 pipeline_id） */
        private List<KnownPipeline> knownPipelines = List.of();
    }

    /** 平台侧已知流水线元信息（配置登记项） */
    @Data
    public static class KnownPipeline {

        /** 流水线 ID */
        private String pipelineId;

        /** 流水线名称 */
        private String pipelineName;
    }

    @Data
    public static class GapImport {

        /** 单次条件导入 clip 数上限（超限拒绝并提示收窄条件，不静默截断） */
        private int maxClips = 10_000;

        /** 条件筛选页码分页批大小（每页一个并行复核任务） */
        private int pageSize = 1_000;

        /** 条件导入并行页任务线程数（专用线程池，为 PG 连接池预留余量） */
        private int parallelism = 4;
    }
}
