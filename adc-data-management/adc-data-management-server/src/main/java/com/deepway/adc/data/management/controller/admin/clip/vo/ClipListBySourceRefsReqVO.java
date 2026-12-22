package com.deepway.adc.data.management.controller.admin.clip.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.util.List;

@Schema(description = "管理后台 - 按 PingCode ID 批量查询 Clip Request VO")
@Data
public class ClipListBySourceRefsReqVO {

    @Schema(description = "PingCode ID 列表（对应 dm_clip.source_ref_id），最多 1000 个",
            requiredMode = Schema.RequiredMode.REQUIRED, example = "[\"10182\", \"10183\"]")
    @NotEmpty(message = "pingCodeNoList 不能为空")
//    @Size(max = 1000, message = "pingCodeNoList 一次最多查询 1000 个")
    private List<String> pingCodeNoList;

}
