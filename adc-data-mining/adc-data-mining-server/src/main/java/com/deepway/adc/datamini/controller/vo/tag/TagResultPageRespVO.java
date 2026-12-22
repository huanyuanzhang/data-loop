package com.deepway.adc.datamini.controller.vo.tag;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

/**
 * 实体标签结果游标翻页响应 VO。
 *
 * <p>不再返回总条数，前端按 {@code hasNext} 与两个游标做上一页/下一页。</p>
 */
@Data
public class TagResultPageRespVO {

    @Schema(description = "当前页数据，按创建时间倒序、ID 倒序排列。")
    private List<TagResultRespVO> list;

    @Schema(description = "是否还有下一页（更旧的数据）。")
    private Boolean hasNext;

    @Schema(description = "下一页游标，翻下一页时原样回传；无下一页时为空。")
    private String nextCursor;

    @Schema(description = "上一页游标，翻上一页时原样回传；已在首页时为空。")
    private String prevCursor;

    public TagResultPageRespVO() {
    }

    public TagResultPageRespVO(List<TagResultRespVO> list, Boolean hasNext, String nextCursor, String prevCursor) {
        this.list = list;
        this.hasNext = hasNext;
        this.nextCursor = nextCursor;
        this.prevCursor = prevCursor;
    }
}
