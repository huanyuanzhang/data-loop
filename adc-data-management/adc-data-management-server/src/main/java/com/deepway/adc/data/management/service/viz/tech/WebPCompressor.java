package com.deepway.adc.data.management.service.viz.tech;

import com.deepway.adc.data.management.service.viz.source.MemberBytes;
import com.sksamuel.scrimage.ImmutableImage;
import com.sksamuel.scrimage.webp.WebpWriter;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executor;

/**
 * 图片压缩（scrimage → WebP，参数化目标尺寸）
 *
 * <p>可视化查看场景：牺牲分辨率换取前端解码速度与内存占用。
 * 压缩失败时降级返回原图，不中断批量流程。</p>
 */
@Component
@Slf4j
public class WebPCompressor {

    /** WebP 默认质量 */
    public static final int DEFAULT_QUALITY = 75;
    /** 批量压缩默认目标高度（150p） */
    public static final int DEFAULT_HEIGHT = 150;

    private final Executor imageExecutor;

    public WebPCompressor(@Qualifier("vizImageExecutor") Executor imageExecutor) {
        this.imageExecutor = imageExecutor;
    }

    /**
     * 将图片字节压缩为 WebP（保持宽高比，缩到目标高度，不放大）
     *
     * @return 压缩后的 WebP 字节；压缩失败时返回原字节（降级，不中断）
     */
    public byte[] compressToWebP(byte[] src, int targetHeight, int quality) {
        try {
            ImmutableImage image = ImmutableImage.loader().fromBytes(src);
            if (image.height <= targetHeight) {
                return src;
            }
            return image.scaleToHeight(targetHeight)
                    .bytes(new WebpWriter().withQ(quality));
        } catch (Exception e) {
            log.warn("[compressToWebP][图片压缩失败，返回原图降级 height={} quality={} err={}]",
                    targetHeight, quality, e.getMessage());
            return src;
        }
    }

    /**
     * 批量压缩成员字节：图片帧压 WebP（height 缺省 150p），非图片原样返回；失败项保持 null
     *
     * @param results 与 refs 同序的成员读取结果
     * @param height  目标高度，null 时取 150p
     */
    public List<byte[]> compressMembers(List<MemberBytes> results, Integer height) {
        int targetHeight = height != null && height > 0 ? height : DEFAULT_HEIGHT;

        List<CompletableFuture<byte[]>> futures = new ArrayList<>(results.size());
        for (MemberBytes mb : results) {
            if (mb == null) {
                futures.add(CompletableFuture.completedFuture(null));
            } else if (mb.contentType().startsWith("image/")) {
                futures.add(CompletableFuture.supplyAsync(
                        () -> compressToWebP(mb.buf(), targetHeight, DEFAULT_QUALITY), imageExecutor));
            } else {
                // 非图片（如 PCD）：原样返回
                futures.add(CompletableFuture.completedFuture(mb.buf()));
            }
        }
        CompletableFuture.allOf(futures.toArray(new CompletableFuture[0])).join();

        List<byte[]> frames = new ArrayList<>(results.size());
        for (CompletableFuture<byte[]> f : futures) {
            frames.add(f.join());
        }
        return frames;
    }
}
