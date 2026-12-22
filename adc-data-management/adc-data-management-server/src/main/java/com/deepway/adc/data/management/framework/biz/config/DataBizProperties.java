package com.deepway.adc.data.management.framework.biz.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.cloud.context.config.annotation.RefreshScope;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Map;

/**
 * 业务配置
 */
@Component
@ConfigurationProperties(prefix = "adc.data.biz")
@RefreshScope
@Data
public class DataBizProperties {

    /**
     * Foxglove 访问地址前缀
     */
    private String foxgloveUrlPrefix = "https://traffic-viewer.deepway-inc.com/?ds=remote-file&ds.url=";

    private String mcapPipelineId = "926aac43-4c67-49ff-96b8-f72983610af6";

    /**
     * ebag合包流水线ID
     */
    private String ebagMergePipelineId = "9759dddf-183b-454f-855f-bfdac81dc170";

    /**
     * 切Clip流水线ID
     */
    private String clipSegmentPipelineId = "b4d59c98-7eb6-4204-acd7-47d50e212db7";

    /**
     * 原始数据（bag/ebag）切Clip流水线ID
     */
    private String rawDataClipSegmentPipelineId = "9d6826a1-b037-4733-be68-32420641474e";

    /**
     * 原始数据切Clip最小时长阈值（秒），默认32
     */
    private Integer rawDataClipMinTailDurationSec = 32;

    /**
     * bag主从配对DB兜底扫描天数：仅回填创建时间在该天数内的未配对master，默认100天
     */
    private Integer rawDataPairFallbackScanDays = 20;

    /**
     * ebag master入库后延迟触发clip切分的时间（分钟），默认30分钟
     */
    private Integer ebagClipDelayMinutes = 30;

    /**
     * ebag触发clip切分的起始时间（yyyy-MM-dd HH:mm:ss），仅处理创建时间晚于该时间的master
     */
    private String ebagClipStartTime = "2026-08-18 00:00:00";

    /**
     * bag主从配对时，slave覆盖master允许的时间间隙（秒），间隙小于该值视为完全覆盖，默认5秒
     */
    private Integer rawDataPairCoverToleranceSec = 3;

    /**
     * bag主从配对比例达标阈值（百分比）：未覆盖时长超过绝对容差但未超过 master时长×该比例 时进入宽限期等待，
     * 0 表示关闭比例放宽（仅绝对容差生效），默认1（即1%）
     */
    private Integer rawDataPairCoverRatioPercent = 5;

    /**
     * bag主从配对比例达标后的宽限期（天）：以 master及已匹配slave 中最晚的创建时间为锚点，
     * 超过该天数仍未完全覆盖则按比例达标触发切clip，默认7天
     */
    private Integer rawDataPairRatioGraceDays = 7;

    /**
     * Clip标准化流水线ID
     */
    private String clipStandardizePipelineId = "4f2f5c9e-b7d1-4cd1-aa07-dc41cc798342";

    /**
     * Clip相机有损压缩流水线ID（标准化完成后触发，输入 clip_no/clip_path；未配置时跳过触发）
     */
    private String clipCameraLossyPipelineId = "27ffc27e-a1aa-42d1-8e95-b79f3ba73fd6";
    /**
     * Clip标准化触发兜底任务开关（扫描 SEGMENTED 超时 clip 重新触发标准化）
     */
    private Boolean clipStandardizeRecoveryEnabled = true;

    /**
     * Clip标准化触发兜底：clip 创建超过该分钟数仍为 SEGMENTED 才重触发（避开正常在途的）
     */
    private Integer clipStandardizeRecoveryMinAgeMinutes = 30;

    /**
     * Clip标准化触发兜底：单轮扫描最大处理条数
     */
    private Integer clipStandardizeRecoveryBatchSize = 100;

    /**
     * 切clip流水线触发兜底任务开关（扫描 created 超时 alg 切片重新触发）
     */
    private Boolean clipPipelineRecoveryEnabled = false;

    /**
     * 切clip流水线触发兜底：切片更新时间超过该分钟数仍为 created 才重触发（解压完成置 created 时刷新 update_time，避开正常在途的）
     */
    private Integer clipPipelineRecoveryMinAgeMinutes = 30;

    /**
     * 切clip流水线触发兜底：单轮扫描最大处理条数
     */
    private Integer clipPipelineRecoveryBatchSize = 100;

    /**
     * alg 包大小告警阈值（GB）：小于该值推送钉钉告警（疑似异常数据）
     */
    private Double algPackageWarnSizeGb = 5D;

    /**
     * 可视化流水线桶名
     */
    private String mcapPipelineOutputBucket = "adc-data-process-test";

    /**
     * 模块对应可视化类型配置
     * key: moduleName（如 alg、pnc）
     * value: 可视化类型，逗号分隔（如 "nn,alg"）
     */
    private Map<String, String> moduleVizTypes;

    /**
     * 可视化类型对应topic导出配置
     * key: vizType（如 nn、alg、pnc）
     * value: topicProfileConfig JSON字符串
     */
    private Map<String, String> vizTopicProfileConfig;

    /**
     * Clip输出桶名
     */
    private String clipOutputBucket = "adc-data-process-test";

    /**
     * 临时批量触发clip切分流水线开关（生产资源紧张时可关闭）
     */
    private Boolean clipBackfillEnabled = false;

    /**
     * 临时批量触发clip切分流水线时每条触发后的休眠时间（秒），默认120秒
     */
    private Integer clipBackfillIntervalSec = 120;

    /**
     * 数据集资产桶名（manifest/items/statistics）
     */
    private String datasetAssetBucket = "adc-data-asset-test";

    /**
     * 数据集资产 items.parquet 分片上传单片大小（MB），默认 64
     */
    private Integer datasetAssetUploadPartSizeMb = 64;

    /**
     * 数据集资产 items.parquet 分片上传并行度，默认 4
     */
    private Integer datasetAssetUploadParallelism = 4;

    /**
     * 挖掘平台服务名（Nacos）
     */
    private String miningServiceName = "mining-platform";

    /**
     * 挖掘任务 clip 分页大小
     * todo 发版
     */
    private Integer miningPageSize = 1;

    /**
     * 导入任务 RUNNING 心跳超时（秒），超时判定为僵尸任务
     */
    private Integer miningHeartbeatTimeoutSec = 600;

    /**
     * 续跑定时任务单次扫描最大 job 数
     */
    private Integer miningScanBatchSize = 50;

    /**
     * 数据集标签分布接口基地址（阿里云 API 网关）
     */
    private String datasetTagDistBaseUrl = "https://07d170efc3ed426aa8d3de4c514e9ea4-cn-hangzhou.alicloudapi.com";

    /**
     * 数据集标签分布接口 AppCode 鉴权码
     */
    private String datasetTagDistAppCode;

    /**
     * 数据集标签分布接口路径后缀：追加到每个接口路径末尾（如 /dataset/tag/keys/prod），
     * 生产环境配置 /prod 区分网关环境，测试环境留空
     */
    private String datasetTagDistPathSuffix;

    /**
     * 撤销 GT 交付的标注任务类型白名单（Nacos 配置 adc.data.biz.gt-revoke-task-type-whitelist）：
     * 撤销接口按此校验 taskType，只允许撤销白名单内的标注项目；未配置或为空时不校验（仅记日志），避免影响存量调用
     */
    private List<String> gtRevokeTaskTypeWhitelist;

    /**
     * 钉钉告警机器人 webhook（钉钉群自定义机器人地址）；为空时不发送
     */
    private String dingTalkAlertWebhook;

    /**
     * 钉钉机器人加签密钥（SEC 开头），安全设置为加签时必填；关键词方式留空
     */
    private String dingTalkAlertSecret;

    /**
     * 钉钉告警推送总开关：关闭后只记日志不推送（测试环境可关闭）
     */
    private Boolean dingTalkAlertEnabled = false;

    /**
     * 仿真平台地址（数据集版本发布后异步触发预热）；为空时不触发预热
     */
    private String simPreheatBaseUrl;

    /**
     * 数据集跨云同步流水线ID
     */
    private String datasetSyncPipelineId = "5725159c-b389-49f1-805a-aea0cd2c93e2";

    /**
     * 跨云同步兜底任务开关（扫描同步中超时未上报终态的任务，PENDING 行置 FAILED 暴露人工排查）
     */
    private Boolean datasetSyncRecoveryEnabled = false;

    /**
     * 跨云同步兜底：任务 update_time 超过该分钟数仍为同步中才兜底处理
     * （批量终态到达会刷新 update_time，长时间无消息判定流水线实例已死）
     */
    private Integer datasetSyncRecoveryStaleMinutes = 720;

    /**
     * 跨云同步兜底：单轮扫描最大处理任务数
     */
    private Integer datasetSyncRecoveryBatchSize = 50;

    /**
     * 数据集跨云同步目标列表
     * key: 目标区域编码；存储连接配置从 adc.object-storage.clients 按 scheme 引用
     */
    private Map<String, DatasetSyncTargetConfig> datasetSyncTargets;

    /**
     * 数据集跨云同步目标配置项（仅同步语义；对象存储连接配置见 adc.object-storage.clients）
     */
    @Data
    public static class DatasetSyncTargetConfig {

        /**
         * 目标存储协议，对应 adc.object-storage.clients 的 key（oss / s3）
         */
        private String scheme;

        /**
         * 源桶 -> 目标桶映射（如 "adc-data-process-prod": "adc-data-process-oss-prod"）
         */
        private Map<String, String> bucketMapping;
    }

}
