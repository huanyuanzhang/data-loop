package com.deepway.adc.data.management.service.viz.tech;

import java.nio.ByteBuffer;
import java.util.List;

/**
 * BIMG 批量图片二进制打包（前后端契约，与 Node 版 clip-viewer 字节级兼容）
 *
 * <p>格式（大端）：</p>
 * <pre>
 *   [4B magic "BIMG" = 0x42494d47]
 *   [4B frameCount]
 *   [frameCount × 4B length]   # length=0 表示该帧失败
 *   [frameCount × bytes]       # 各帧字节按序排列
 * </pre>
 */
public final class BimgPacker {

    /** BIMG 批量图片响应的 magic header（"BIMG"） */
    public static final int BIMG_MAGIC = 0x42494D47;

    private BimgPacker() {
    }

    /**
     * 将多帧字节打包为 BIMG 二进制
     *
     * @param frames 按序的帧字节数组，null 表示失败帧（对应 length=0）
     */
    public static byte[] pack(List<byte[]> frames) {
        int manifestSize = 8 + frames.size() * 4;
        int bodySize = 0;
        for (byte[] f : frames) {
            bodySize += f == null ? 0 : f.length;
        }
        ByteBuffer out = ByteBuffer.allocate(manifestSize + bodySize);
        out.putInt(BIMG_MAGIC);
        out.putInt(frames.size());
        for (byte[] f : frames) {
            out.putInt(f == null ? 0 : f.length);
        }
        for (byte[] f : frames) {
            if (f != null) {
                out.put(f);
            }
        }
        return out.array();
    }
}
