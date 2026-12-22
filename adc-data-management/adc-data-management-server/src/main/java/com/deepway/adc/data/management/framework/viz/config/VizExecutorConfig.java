package com.deepway.adc.data.management.framework.viz.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.util.concurrent.Executor;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Clip 可视化 IO/压缩线程池
 *
 * <p>分段拉取为 IO 密集型（BOS 高延迟等待），线程数 16 以支撑多路相机并发；
 * 图片压缩为 CPU 密集型（sharp/scrimage 解码+缩放+编码），线程数 8 平衡 CPU 与内存峰值。</p>
 */
@Configuration
public class VizExecutorConfig {

    @Bean("vizSegmentExecutor")
    public Executor vizSegmentExecutor() {
        return pool("viz-segment", 16);
    }

    @Bean("vizImageExecutor")
    public Executor vizImageExecutor() {
        return pool("viz-image", 8);
    }

    private static Executor pool(String name, int size) {
        AtomicInteger seq = new AtomicInteger();
        return Executors.newFixedThreadPool(size, r -> {
            Thread t = new Thread(r, name + "-" + seq.incrementAndGet());
            t.setDaemon(true);
            return t;
        });
    }
}
