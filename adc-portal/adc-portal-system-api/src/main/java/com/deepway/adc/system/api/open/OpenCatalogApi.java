package com.deepway.adc.system.api.open;

import com.deepway.adc.framework.common.enums.RpcConstants;
import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.system.api.open.dto.OpenCatalogApiDetailRespDTO;
import com.deepway.adc.system.api.open.dto.OpenCatalogApiPageReqDTO;
import com.deepway.adc.system.api.open.dto.OpenCatalogApiRespDTO;
import com.deepway.adc.system.api.open.dto.OpenCatalogGroupRespDTO;
import com.deepway.adc.system.enums.ApiConstants;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.cloud.openfeign.SpringQueryMap;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;

import java.util.List;

@FeignClient(name = RpcConstants.SYSTEM_NAME)
@Tag(name = "RPC 服务 - 开放平台公开目录")
public interface OpenCatalogApi {

    String PREFIX = ApiConstants.PREFIX + "/open/catalog";

    @GetMapping(PREFIX + "/page-api")
    @Operation(summary = "获得已发布 API 的公开目录分页")
    CommonResult<PageResult<OpenCatalogApiRespDTO>> pageApi(@SpringQueryMap OpenCatalogApiPageReqDTO pageReqDTO);

    @GetMapping(PREFIX + "/list-group")
    @Operation(summary = "获得已发布 API 所属的服务组清单")
    CommonResult<List<OpenCatalogGroupRespDTO>> listGroup();

    @GetMapping(PREFIX + "/get-by-api-code")
    @Operation(summary = "获得已发布 API 的公开详情", description = "含入参与出参定义，供门户详情页渲染；未发布或不存在返回 null")
    CommonResult<OpenCatalogApiDetailRespDTO> getApiByApiCode(@RequestParam("apiCode") String apiCode);

}
