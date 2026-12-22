package com.deepway.adc.data.management.enums.clip;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * CLIP 帧索引刷数单条结果枚举。
 *
 * <p>刷数是「能刷的刷进去，刷不了的记原因继续往下走」，单条失败绝不中断整批，
 * 因此这里穷举所有跳过原因，跑完按枚举计数打进汇总日志，便于事后定位是数据问题还是链路问题。</p>
 */
@Getter
@AllArgsConstructor
public enum ClipFrameBackfillResultEnum {

    /** latest.json 取到版本，帧号已落库。 */
    SAVED("SAVED", "已落库"),
    /** latest.json 不存在，回退用 dm_clip.standardization_version 后落库。 */
    SAVED_BY_FALLBACK("SAVED_BY_FALLBACK", "回退版本后落库"),
    /** dm_clip.clip_no 为空，落库没有定位键。 */
    CLIP_NO_MISSING("CLIP_NO_MISSING", "clip_no 为空"),
    /** dm_clip.clip_path 为空，拼不出 BOS 路径。 */
    CLIP_PATH_MISSING("CLIP_PATH_MISSING", "clip_path 为空"),
    /** dm_clip.tenant_id 为空，无法确定归属租户。 */
    TENANT_MISSING("TENANT_MISSING", "tenant_id 为空"),
    /** latest.json 不存在，且 dm_clip 上也没有标准化版本可回退。 */
    VERSION_MISSING("VERSION_MISSING", "取不到标准化版本"),
    /** 版本有了，但对应目录下的 index.json 不存在。 */
    INDEX_MISSING("INDEX_MISSING", "index.json 不存在"),
    /** index.json 存在，但 frames 里一个帧级 frame_id 都没取到。 */
    FRAME_EMPTY("FRAME_EMPTY", "帧号为空"),
    /** BOS 或数据库异常，本条跳过。 */
    FAILED("FAILED", "处理异常");

    private final String result;

    private final String desc;

}
