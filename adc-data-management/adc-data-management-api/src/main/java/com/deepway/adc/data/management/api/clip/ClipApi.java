package com.deepway.adc.data.management.api.clip;

import com.deepway.adc.data.management.dto.ClipDTO;
import com.deepway.adc.data.management.dto.ClipListByPingCodeReqDTO;
import com.deepway.adc.data.management.enums.ApiConstants;
import com.deepway.adc.framework.common.pojo.CommonResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;

import java.util.List;

/**
 * Clip RPC 服务：供其它微服务通过 Feign 调用
 */
@FeignClient(name = ApiConstants.NAME)
@Tag(name = "RPC 服务 - Clip")
public interface ClipApi {

    String PREFIX = ApiConstants.PREFIX + "/clip";

    @PostMapping(PREFIX + "/list-by-ping-codes")
    @Operation(summary = "按 PingCode ID 批量查询 Clip 列表，单次最多 1000 个")
    CommonResult<List<ClipDTO>> getClipListByPingCodeNos(@Valid @RequestBody ClipListByPingCodeReqDTO reqDTO);

}
