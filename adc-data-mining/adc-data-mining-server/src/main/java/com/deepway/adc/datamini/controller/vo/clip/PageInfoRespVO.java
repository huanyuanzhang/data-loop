package com.deepway.adc.datamini.controller.vo.clip;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;

/**
 * 分页信息
 * <p>
 * firstClipId / lastClipId 为本页数据锚点（游标翻页回传）：
 * 下一页请求传 endClipId=lastClipId + direction=NEXT，
 * 上一页请求传 startClipId=firstClipId + direction=PREV。
 */
@Schema(description = "分页信息")
@Data
@NoArgsConstructor
@AllArgsConstructor
public class PageInfoRespVO implements Serializable {

    @Schema(description = "当前页码", example = "1")
    private int pageNum;

    @Schema(description = "每页条数", example = "20")
    private int pageSize;

    @Schema(description = "总记录数")
    private long total;

    @Schema(description = "总页数")
    private int totalPages;

    @Schema(description = "是否还有更多数据")
    private boolean hasMore;

    @Schema(description = "本页首条 clipId（游标翻页回传）")
    private String firstClipId;

    @Schema(description = "本页末条 clipId（游标翻页回传）")
    private String lastClipId;

    @Schema(description = "是否还有上一页数据")
    private boolean hasPrev;

    /**
     * 兼容旧调用的五参构造 — 无锚点（空页/错误响应）
     */
    public PageInfoRespVO(int pageNum, int pageSize, long total, int totalPages, boolean hasMore) {
        this.pageNum = pageNum;
        this.pageSize = pageSize;
        this.total = total;
        this.totalPages = totalPages;
        this.hasMore = hasMore;
    }
}
