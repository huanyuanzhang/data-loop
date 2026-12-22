package com.deepway.adc.data.management.dto;

import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.io.Serializable;
import java.util.List;

/**
 * 按 PingCode ID 批量查询 Clip 请求 DTO
 */
@Data
public class ClipListByPingCodeReqDTO implements Serializable {

    private static final long serialVersionUID = 1L;

    /**
     * PingCode ID 列表（对应 dm_clip.source_ref_id），最多 1000 个
     */
    @NotEmpty(message = "pingCodeNoList 不能为空")
    @Size(max = 1000, message = "pingCodeNoList 一次最多查询 1000 个")
    private List<String> pingCodeNoList;

}
