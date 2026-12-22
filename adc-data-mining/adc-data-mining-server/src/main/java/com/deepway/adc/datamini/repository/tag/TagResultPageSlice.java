package com.deepway.adc.datamini.repository.tag;

import com.deepway.adc.datamini.dal.dataobject.tag.TagResultDO;

import java.util.List;

/**
 * 标签结果游标翻页的数据库切片。
 *
 * <p>{@code records} 已按创建时间倒序、ID 倒序排列并裁剪到一页；
 * {@code hasNext} 表示还有更旧的下一页，{@code hasPrev} 表示还有更新的上一页。
 * 游标字符串由 Service 依据首行/末行编码，Repository 不感知游标格式。</p>
 */
public record TagResultPageSlice(List<TagResultDO> records, boolean hasNext, boolean hasPrev) {

    /** 空切片：无数据、无上下页。 */
    public static TagResultPageSlice empty() {
        return new TagResultPageSlice(List.of(), false, false);
    }
}
