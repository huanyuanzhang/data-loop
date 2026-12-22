package com.deepway.adc.datamini.enums;

/**
 * 游标翻页方向
 * <p>
 * 配合 {@code PageReqVO.startClipId / endClipId} 双锚点实现双向游标分页：
 * 下一页以当前页末条（endClipId）为锚点向后取数，上一页以当前页首条（startClipId）
 * 为锚点向前取数（取回后统一反转为升序返回）。
 */
public enum DirectionEnum {
    /**
     * 下一页：clip_id &gt; endClipId，ORDER BY clip_id ASC
     */
    NEXT,

    /**
     * 上一页：clip_id &lt; startClipId，ORDER BY clip_id DESC（Java 侧反转回 ASC）
     */
    PREV
}
