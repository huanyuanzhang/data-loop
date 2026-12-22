package com.deepway.adc.datamini.controller.vo.mining;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

/**
 * 挖掘任务结果 clipNo 分页响应（6.6）
 * <p>
 * 字段名 clipNos（Q11）：值为 dm_clip.clip_no（H2），不是自增主键 clipId。
 */
@Data
@Schema(description = "挖掘任务结果 clipNo 分页响应")
public class MiningTaskClipPageRespVO {

    @Schema(description = "结果 clipNo 列表")
    private List<String> clipNos;

    @Schema(description = "当前页码", example = "1")
    private Integer pageNum;

    @Schema(description = "每页条数", example = "20")
    private Integer pageSize;

    @Schema(description = "总记录数")
    private Long total;

    @Schema(description = "总页数")
    private Long totalPages;
}
