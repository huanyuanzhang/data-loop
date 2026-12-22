package com.deepway.adc.datamini.controller.vo.clip;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/**
 * Clip 编号全量查询响应
 */
@Schema(description = "Clip 编号全量查询响应")
@Data
@NoArgsConstructor
@AllArgsConstructor
public class ClipNoListRespVO {

    @Schema(description = "clipNo 列表（不分页；命中数达到数量上限时仅返回前 N 条）")
    private List<String> clipNoList;

}
