package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.config.TaggerProperties;
import com.deepway.adc.datamini.repository.TaggerCallbackRecordRepository;
import com.deepway.adc.datamini.service.dto.tagger.TaggerCallbackFailSampleBO;
import com.deepway.adc.datamini.service.dto.tagger.TaggerCallbackFailStatBO;
import com.deepway.adc.datamini.service.support.TaggerDingTalkNotifier;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Tagger 失败监控告警服务（doc/tagger-error-notice-design.md）：
 * 扫 tagger_callback_record 窗口 FAILED 行 → 分级判定 → 钉钉外发；顺带保留期清理。
 * <p>
 * 纯读路径（不写任何业务状态表）；任何失败只记日志不影响主链路。
 * 分级：窗口失败总数达阈值 → 平台级故障；连续 N 轮有失败 → 持续故障；否则常规汇总。
 * 阈值只升级文案不抑制发送（任何失败都报，避免漏报）。
 * "连续轮次"为唯一运行时状态（Redis 计数器，窗口无失败清零）。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class TaggerErrorNoticeService {

    /** 连续失败轮次计数器 key（TTL = windowSec × 2，窗口无失败清零） */
    private static final String CONTINUOUS_ROUNDS_KEY = "tagger:error-notice:continuous-rounds";

    /** 每个 (tagger, 错误码) 组展示的示例详情条数上限 */
    private static final int SAMPLE_LIMIT = 3;

    /** 单条示例详情展示截断长度（超出截断并加省略号） */
    private static final int SAMPLE_MESSAGE_MAX_LENGTH = 100;

    private final TaggerCallbackRecordRepository callbackRecordRepository;
    private final TaggerProperties taggerProperties;
    private final StringRedisTemplate stringRedisTemplate;
    private final TaggerDingTalkNotifier dingTalkNotifier;

    /**
     * 单轮扫描：窗口失败聚合 → 分级 → 外发；窗口无失败清零连续计数不发送。
     */
    public void scanOnce() {
        TaggerProperties.ErrorNotice cfg = taggerProperties.getErrorNotice();
        cleanupExpired(cfg);
        List<TaggerCallbackFailStatBO> stats = callbackRecordRepository.selectFailedStatsInWindow(cfg.getWindowSec());
        if (stats.isEmpty()) {
            stringRedisTemplate.delete(CONTINUOUS_ROUNDS_KEY);
            return;
        }
        long totalFail = stats.stream().mapToLong(TaggerCallbackFailStatBO::getFailCnt).sum();
        long clipCnt = callbackRecordRepository.countFailedClipsInWindow(cfg.getWindowSec());
        List<TaggerCallbackFailSampleBO> samples =
                callbackRecordRepository.selectFailedSamplesInWindow(cfg.getWindowSec(), SAMPLE_LIMIT);
        long rounds = incrementContinuousRounds(cfg.getWindowSec());
        Level level = decideLevel(totalFail, cfg.getPlatformFailThreshold(), rounds, cfg.getContinuousRounds());
        String markdown = buildMarkdown(level, totalFail, clipCnt, rounds, cfg.getWindowSec(), stats, samples);
        log.warn("[TaggerErrorNoticeService] 失败告警 level={}, failCnt={}, clipCnt={}, rounds={}",
                level, totalFail, clipCnt, rounds);
        dingTalkNotifier.sendErrorNotice(title(level), markdown);
    }

    /** 保留期清理（独立 try-catch：清理失败不影响告警） */
    private void cleanupExpired(TaggerProperties.ErrorNotice cfg) {
        if (cfg.getRetentionDays() <= 0) {
            return;
        }
        try {
            int deleted = callbackRecordRepository.deleteExpired(cfg.getRetentionDays(), cfg.getCleanupBatchSize());
            if (deleted > 0) {
                log.info("[TaggerErrorNoticeService] 保留期清理删除 {} 行（retentionDays={}）", deleted,
                        cfg.getRetentionDays());
            }
        } catch (Exception e) {
            log.error("[TaggerErrorNoticeService] 保留期清理失败（不影响告警）", e);
        }
    }

    /** 连续失败轮次 +1 并续期（TTL = windowSec × 2，覆盖调度抖动） */
    private long incrementContinuousRounds(int windowSec) {
        Long rounds = stringRedisTemplate.opsForValue().increment(CONTINUOUS_ROUNDS_KEY);
        stringRedisTemplate.expire(CONTINUOUS_ROUNDS_KEY, Duration.ofSeconds(windowSec * 2L));
        return rounds == null ? 1 : rounds;
    }

    /** 告警级别 */
    enum Level {
        /** 平台级故障：窗口失败总数达阈值，疑似平台侧问题 */
        PLATFORM,
        /** 持续故障：连续 N 轮窗口均有失败 */
        PERSISTENT,
        /** 常规汇总：窗口内有失败但未达上述条件 */
        SUMMARY
    }

    /**
     * 分级判定（纯逻辑便于单测）：平台级阈值优先于持续轮次；
     * 任何失败都发送，阈值只升级文案。
     */
    static Level decideLevel(long failCount, int platformFailThreshold, long continuousRounds,
                             int continuousThreshold) {
        if (failCount >= platformFailThreshold) {
            return Level.PLATFORM;
        }
        if (continuousRounds >= continuousThreshold) {
            return Level.PERSISTENT;
        }
        return Level.SUMMARY;
    }

    static String title(Level level) {
        return switch (level) {
            case PLATFORM -> "【P0】Tagger 打标失败告警（平台级故障）";
            case PERSISTENT -> "【P1】Tagger 打标失败告警（持续故障）";
            case SUMMARY -> "Tagger 打标失败告警";
        };
    }

    /**
     * 组装 markdown（纯逻辑便于单测）：级别 + 失败总数 + 涉及 clip 数 + 连续轮次 +
     * 按 tagger/error_code 分布，每个分布行内嵌最多 SAMPLE_LIMIT 条错误详情示例。
     * 不含重跑建议与存量池（后续阶段）。
     */
    static String buildMarkdown(Level level, long totalFail, long clipCnt, long rounds, int windowSec,
                                List<TaggerCallbackFailStatBO> stats, List<TaggerCallbackFailSampleBO> samples) {
        StringBuilder md = new StringBuilder();
        md.append("### ").append(title(level)).append("\n\n");
        md.append("- **统计窗口**：近 ").append(windowSec).append(" 秒\n");
        md.append("- **失败总数**：").append(totalFail).append(" 条\n");
        md.append("- **涉及 clip**：").append(clipCnt).append(" 个\n");
        md.append("- **连续失败轮次**：第 ").append(rounds).append(" 轮\n");
        if (level == Level.PLATFORM) {
            md.append("- **提示**：失败集中出现，疑似平台级故障，建议先排查流水线平台状态\n");
        } else if (level == Level.PERSISTENT) {
            md.append("- **提示**：失败持续出现，非偶发，建议排查根因\n");
        }
        Map<String, Map<String, List<String>>> samplesByGroup = new LinkedHashMap<>();
        for (TaggerCallbackFailSampleBO sample : samples) {
            samplesByGroup.computeIfAbsent(sample.getTaggerCode(), k -> new LinkedHashMap<>())
                    .computeIfAbsent(sample.getErrorCode(), k -> new ArrayList<>())
                    .add(sample.getErrorMessage());
        }
        md.append("\n**失败分布**（tagger / 错误码 / 错误详情）：\n");
        for (TaggerCallbackFailStatBO stat : stats) {
            md.append("- ").append(taggerLabel(stat)).append("：").append(stat.getErrorCode())
                    .append(' ').append(stat.getFailCnt()).append(" 条（").append(stat.getClipCnt())
                    .append(" 个 clip）").append('\n');
            List<String> messages = samplesByGroup
                    .getOrDefault(stat.getTaggerCode(), Map.of()).get(stat.getErrorCode());
            if (messages != null) {
                for (String message : messages) {
                    md.append("  - ").append(sampleMessage(message)).append('\n');
                }
            }
        }
        return md.toString();
    }

    /** 示例详情展示：折行为单行避免破坏 markdown 列表，超 SAMPLE_MESSAGE_MAX_LENGTH 截断加省略号 */
    private static String sampleMessage(String message) {
        String oneLine = message.replace("\r\n", " ").replace('\n', ' ').replace('\r', ' ');
        return oneLine.length() <= SAMPLE_MESSAGE_MAX_LENGTH ? oneLine
                : oneLine.substring(0, SAMPLE_MESSAGE_MAX_LENGTH) + "…";
    }

    /** 分布行 tagger 标签：'' 哨兵行（无 results 无 inputs）显示为 item 失败 */
    private static String taggerLabel(TaggerCallbackFailStatBO stat) {
        if (stat.getTaggerCode() == null || stat.getTaggerCode().isEmpty()) {
            return "item失败(无tagger明细)";
        }
        return stat.getTaggerCode();
    }
}
