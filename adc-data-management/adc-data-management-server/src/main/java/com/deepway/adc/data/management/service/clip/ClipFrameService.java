package com.deepway.adc.data.management.service.clip;

import com.deepway.adc.data.management.enums.clip.ClipFrameBackfillResultEnum;

/**
 * CLIP 对齐帧索引 Service。
 *
 * <p>把 {@code label_10hz/index.json} 里的帧级 {@code frames[].frame_id} 落到 {@code dm_clip_frame}，
 * 一个 CLIP 一行，新的标准化版本覆盖旧行。两条入口共用同一套「拼路径 → 下载 → 流式取帧号 → 覆盖写入」：</p>
 * <ul>
 *     <li>{@link #saveClipFrames}：clip-standardize-callback 消息实时写入，版本由消息 outputs 直接给出；</li>
 *     <li>{@link #backfillClipFrames}：管理后台手动触发的历史刷数，版本要先从 {@code clip_standardization/latest.json} 取。</li>
 * </ul>
 *
 * <p>两个方法都不抛业务异常：缺字段、对象不存在、帧号为空一律记日志后按「跳过」返回，
 * 避免帧索引这条旁路把标准化回调主链路拖成失败重投。</p>
 */
public interface ClipFrameService {

    /**
     * 消息链路：按 clip_path 与 standardization_version 拼出 index.json 路径，下载后覆盖写入帧号。
     *
     * @param clipNo                 CLIP 全名，落库定位键
     * @param clipPath               CLIP 根路径（bos:/... 或 bos://...），尾斜杠可有可无
     * @param standardizationVersion 标准化版本号，取消息 outputs.standardization_version
     * @param traceTag               日志追踪标识（消息链路传 instanceCode / msgId）
     */
    void saveClipFrames(String clipNo, String clipPath, String standardizationVersion, String traceTag);

    /**
     * 刷数链路：版本优先取 {@code {clip_path}/clip_standardization/latest.json} 的 version，
     * latest.json 不存在时回退用 dm_clip 上已有的 standardization_version，两者都取不到才算失败。
     *
     * @param clipNo          CLIP 全名
     * @param clipPath        CLIP 根路径，取自 dm_clip.clip_path
     * @param fallbackVersion 回退版本，取自 dm_clip.standardization_version，可为空
     * @param traceTag        日志追踪标识（刷数链路传批次号）
     * @return 本条处理结果，供调用方按枚举计数
     */
    ClipFrameBackfillResultEnum backfillClipFrames(String clipNo, String clipPath, String fallbackVersion, String traceTag);
}
