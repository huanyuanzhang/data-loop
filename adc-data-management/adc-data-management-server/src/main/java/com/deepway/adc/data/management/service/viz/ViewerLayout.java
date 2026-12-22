package com.deepway.adc.data.management.service.viz;

/**
 * Clip viewer 目录约定。
 *
 * <p>viewer 是 clip_root 下与 clip_standardization 同级的"预览图片"目录，
 * 由标准化产物二次压缩生成，特征：无版本层级、仅相机图片、{@code data.tar + index.parquet}。</p>
 *
 * <p>目录结构：{@code viewer/viewer_manifest.json} + {@code viewer/camera/<相机名>/data.tar} + index.parquet。</p>
 */
public final class ViewerLayout {

    /** viewer 根目录名（相对 clip_root） */
    public static final String DIR = "viewer";

    /** viewer 清单文件名（证明 viewer 数据集存在） */
    public static final String MANIFEST = "viewer_manifest.json";

    /** 相机图片打包文件名 */
    public static final String DATA_TAR = "data.tar";

    /** parquet 索引文件名（payload.tar 与 data.tar 通用） */
    public static final String INDEX_PARQUET = "index.parquet";

    /** clip_standardization 成员打包文件名 */
    public static final String PAYLOAD_TAR = "payload.tar";

    /** clip_standardization zstd 压缩点云打包文件名（parsed/lidar_zstd，帧级 zstd 压缩 PCD） */
    public static final String PAYLOAD_ZST_TAR = "payload.zst.tar";

    private ViewerLayout() {
    }

    /** 判断 tar 引用是否指向 viewer 目录（相对 clip_root，形如 viewer/camera/&lt;name&gt;/data.tar） */
    public static boolean isViewerTar(String tarRelPath) {
        return tarRelPath != null && tarRelPath.startsWith(DIR + "/");
    }

    /** viewer 清单对象相对 clip_root 的路径 */
    public static String manifestRelPath() {
        return DIR + "/" + MANIFEST;
    }

    /** 生成某相机在 viewer 下的 data.tar 引用（相对 clip_root） */
    public static String cameraTarPath(String cameraName) {
        return DIR + "/camera/" + cameraName + "/" + DATA_TAR;
    }

    /** 由 tar 路径推导 index.parquet 路径（payload.tar / payload.zst.tar / data.tar 统一处理） */
    public static String indexOfTar(String tarPath) {
        if (tarPath.endsWith("/" + PAYLOAD_TAR)) {
            return tarPath.substring(0, tarPath.length() - PAYLOAD_TAR.length()) + INDEX_PARQUET;
        }
        if (tarPath.endsWith("/" + PAYLOAD_ZST_TAR)) {
            return tarPath.substring(0, tarPath.length() - PAYLOAD_ZST_TAR.length()) + INDEX_PARQUET;
        }
        if (tarPath.endsWith("/" + DATA_TAR)) {
            return tarPath.substring(0, tarPath.length() - DATA_TAR.length()) + INDEX_PARQUET;
        }
        throw new IllegalArgumentException("hybrid TAR 路径必须以 payload.tar / payload.zst.tar 或 data.tar 结尾: " + tarPath);
    }
}