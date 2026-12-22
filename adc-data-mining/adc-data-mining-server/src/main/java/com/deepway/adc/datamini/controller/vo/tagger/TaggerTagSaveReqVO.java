package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

/**
 * Tagger 标签清单批量保存请求（upsert 语义，整批校验、整批生效）
 * <p>
 * 幂等：已存在的活跃关联计入 skipped 不重复插入；历史上被逻辑删除的同键关联会被复活复用；
 * 其余新增计入 added。任一 item 校验不通过则整批拒绝，不落库任何一行。
 */
@Data
@Schema(description = "Tagger 标签清单批量保存请求")
public class TaggerTagSaveReqVO {

    @Schema(description = "归属 tagger 业务编码，必填；不校验是否已登记，支持给未登记打标器补清单", example = "SignMisdetTagger")
    private String taggerCode;

    @Schema(description = "待保存的标签清单，必填且非空")
    private List<TaggerTagItemReqVO> items;
}
