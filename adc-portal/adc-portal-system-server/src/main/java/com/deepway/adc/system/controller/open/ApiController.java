package com.deepway.adc.system.controller.open;

import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.datapermission.core.annotation.DataPermission;
import com.deepway.adc.system.controller.open.vo.api.ApiPageReqVO;
import com.deepway.adc.system.controller.open.vo.api.ApiRespVO;
import com.deepway.adc.system.controller.open.vo.api.ApiSaveReqVO;
import com.deepway.adc.system.service.open.ApiService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.annotation.Resource;
import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

/**
 * 管理后台 - 开放平台 API 定义管理
 */
@Tag(name = "管理后台 - 开放平台 API")
@RestController
@RequestMapping("/open/api")
@Validated
@DataPermission(enable = false)
public class ApiController {

    @Resource
    private ApiService apiService;

    @PostMapping("/create")
    @Operation(summary = "创建 API", description = "初始为草稿状态")
    @PreAuthorize("@ss.hasPermission('open:api:create')")
    public CommonResult<Long> createApi(@Valid @RequestBody ApiSaveReqVO reqVO) {
        return success(apiService.createApi(reqVO));
    }

    @PutMapping("/update")
    @Operation(summary = "修改 API", description = "业务标识不可变更")
    @PreAuthorize("@ss.hasPermission('open:api:update')")
    public CommonResult<Boolean> updateApi(@Valid @RequestBody ApiSaveReqVO reqVO) {
        apiService.updateApi(reqVO);
        return success(true);
    }

    @GetMapping("/get")
    @Operation(summary = "API 详情")
    @Parameter(name = "id", description = "API 主键", example = "1024", required = true)
    @PreAuthorize("@ss.hasPermission('open:api:query')")
    public CommonResult<ApiRespVO> getApi(@RequestParam("id") Long id) {
        return success(apiService.getApi(id));
    }

    @PostMapping("/page")
    @Operation(summary = "API 分页")
    @PreAuthorize("@ss.hasPermission('open:api:query')")
    public CommonResult<PageResult<ApiRespVO>> pageApis(@Valid @RequestBody ApiPageReqVO reqVO) {
        return success(apiService.pageApis(reqVO));
    }

    @PutMapping("/publish")
    @Operation(summary = "发布 API", description = "发布前校验转发目标完整性")
    @Parameter(name = "id", description = "API 主键", example = "1024", required = true)
    @PreAuthorize("@ss.hasPermission('open:api:publish')")
    public CommonResult<Boolean> publishApi(@RequestParam("id") Long id) {
        apiService.publishApi(id);
        return success(true);
    }

    @PutMapping("/unpublish")
    @Operation(summary = "下架 API", description = "下架后可重新发布")
    @Parameter(name = "id", description = "API 主键", example = "1024", required = true)
    @PreAuthorize("@ss.hasPermission('open:api:unpublish')")
    public CommonResult<Boolean> unpublishApi(@RequestParam("id") Long id) {
        apiService.unpublishApi(id);
        return success(true);
    }

}
