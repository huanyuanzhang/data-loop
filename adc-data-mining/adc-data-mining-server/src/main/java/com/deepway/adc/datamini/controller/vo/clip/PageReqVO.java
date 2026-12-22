package com.deepway.adc.datamini.controller.vo.clip;

import com.deepway.adc.datamini.enums.DirectionEnum;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import lombok.Data;

import java.io.Serializable;

/**
 * 分页请求
 * <p>
 * 双向游标分页：startClipId 为当前页首条 clipId（上一页锚点），endClipId 为当前页末条
 * clipId（下一页锚点），两者由客户端从上一响应 {@code PageInfoRespVO.firstClipId / lastClipId} 回传。
 * <ul>
 *   <li>下一页：传 endClipId + direction=NEXT → clip_id &gt; 锚点，ASC</li>
 *   <li>上一页：传 startClipId + direction=PREV → clip_id &lt; 锚点，DESC（返回前反转回 ASC）</li>
 *   <li>首页：不传锚点，direction 缺省 NEXT</li>
 * </ul>
 */
@Data
@Schema(description = "分页请求参数")
public class PageReqVO implements Serializable {

    @Schema(description = "页码（从 1 开始）", example = "1")
    @Min(1)
    private int pageNum;

    @Schema(description = "每页条数（1~5000）", example = "20")
    @Min(1)
    @Max(5000)
    private int pageSize;

    @Schema(description = "当前页首条 clipId（上一页锚点，翻页时必填）")
    private String startClipId;

    @Schema(description = "当前页末条 clipId（下一页锚点，翻页时必填）")
    private String endClipId;

    @Schema(description = "翻页方向（NEXT / PREV）")
    private DirectionEnum direction;

    public PageReqVO() {
        if (pageNum < 1) {
            pageNum = 1;
        }
        if (pageSize < 1) {
            pageSize = 20;
        }
        if (pageSize > 5000) {
            pageSize = 5000;
        }
        if (direction == null) {
            direction = DirectionEnum.NEXT;
        }
    }

    /**
     * 兼容旧调用的两参构造 — 无锚点、默认 NEXT（首页）
     */
    public PageReqVO(int pageNum, int pageSize) {
        this.pageNum = pageNum;
        this.pageSize = pageSize;
        this.direction = DirectionEnum.NEXT;
    }

    /**
     * 全参构造
     */
    public PageReqVO(int pageNum, int pageSize, String startClipId, String endClipId, DirectionEnum direction) {
        this.pageNum = pageNum;
        this.pageSize = pageSize;
        this.startClipId = startClipId;
        this.endClipId = endClipId;
        this.direction = direction;
        if (this.pageNum < 1) {
            this.pageNum = 1;
        }
        if (this.pageSize < 1) {
            this.pageSize = 20;
        }
        if (this.pageSize > 5000) {
            this.pageSize = 5000;
        }
        if (this.direction == null) {
            this.direction = DirectionEnum.NEXT;
        }
    }

    /**
     * 按方向取翻页锚点：NEXT → endClipId（当前页末条），PREV → startClipId（当前页首条）
     */
    public String anchorClipId() {
        return direction == DirectionEnum.PREV ? startClipId : endClipId;
    }

    /**
     * 翻页校验：pageNum > 1 时双锚点必填
     */
    @AssertTrue(message = "翻页时（pageNum > 1）startClipId 和 endClipId 不能为空")
    private boolean isCursorRequiredWhenPaging() {
        if (pageNum <= 1) {
            return true;
        }
        return startClipId != null && endClipId != null;
    }
}
