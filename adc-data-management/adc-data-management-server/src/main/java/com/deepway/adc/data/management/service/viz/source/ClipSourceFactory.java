package com.deepway.adc.data.management.service.viz.source;

import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.util.regex.Pattern;

/**
 * Clip 数据源工厂
 *
 * <p>根据根路径判断使用本地 / BOS 数据源。两个实现均为 Spring 单例 Bean，
 * 实例级缓存（parquet 索引缓存）跨请求共享。</p>
 */
@Component
@RequiredArgsConstructor
public class ClipSourceFactory {

    private static final Pattern BOS_PREFIX = Pattern.compile("^bos://?");

    private final LocalClipSource localSource;
    private final BosClipSource bosSource;

    /** 判断是否为 BOS 路径（bos:// 或 bos:/） */
    public static boolean isBosPath(String path) {
        return BOS_PREFIX.matcher(path.trim()).find();
    }

    /**
     * 获取 clipRoot 对应的数据源
     *
     * @param clipRoot clip 根路径（本地绝对路径 或 bos:/bucket/key）
     */
    public ClipSource create(String clipRoot) {
        return isBosPath(clipRoot) ? bosSource : localSource;
    }
}
