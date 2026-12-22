package com.deepway.adc.system.controller.open;

import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.datapermission.core.annotation.DataPermission;
import com.deepway.adc.system.controller.open.vo.app.AppPageReqVO;
import com.deepway.adc.system.controller.open.vo.app.AppRespVO;
import com.deepway.adc.system.controller.open.vo.app.AppSaveReqVO;
import com.deepway.adc.system.controller.open.vo.app.AppSecretRespVO;
import com.deepway.adc.system.controller.open.vo.app.AppStatusReqVO;
import com.deepway.adc.system.service.open.AppService;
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
 * 管理后台 - 开放平台应用管理
 */
@Tag(name = "管理后台 - 开放平台应用")
@RestController
@RequestMapping("/open/app")
@Validated
@DataPermission(enable = false)
public class AppController {

    @Resource
    private AppService appService;

    @PostMapping("/create")
    @Operation(summary = "创建应用", description = "自动生成 appKey/appSecret，完整密钥仅此次返回")
    @PreAuthorize("@ss.hasPermission('open:app:create')")
    public CommonResult<AppSecretRespVO> createApp(@Valid @RequestBody AppSaveReqVO reqVO) {
        return success(appService.createApp(reqVO));
    }

    @PutMapping("/update")
    @Operation(summary = "修改应用", description = "业务标识不可变更")
    @PreAuthorize("@ss.hasPermission('open:app:update')")
    public CommonResult<Boolean> updateApp(@Valid @RequestBody AppSaveReqVO reqVO) {
        appService.updateApp(reqVO);
        return success(true);
    }

    @GetMapping("/get")
    @Operation(summary = "应用详情", description = "密钥仅展示后 4 位")
    @Parameter(name = "id", description = "应用主键", example = "1024", required = true)
    @PreAuthorize("@ss.hasPermission('open:app:query')")
    public CommonResult<AppRespVO> getApp(@RequestParam("id") Long id) {
        return success(appService.getApp(id));
    }

    @PostMapping("/page")
    @Operation(summary = "应用分页", description = "密钥仅展示后 4 位")
    @PreAuthorize("@ss.hasPermission('open:app:query')")
    public CommonResult<PageResult<AppRespVO>> pageApps(@Valid @RequestBody AppPageReqVO reqVO) {
        return success(appService.pageApps(reqVO));
    }

    @PutMapping("/reset-secret")
    @Operation(summary = "重置密钥", description = "完整新密钥仅此次返回")
    @Parameter(name = "id", description = "应用主键", example = "1024", required = true)
    @PreAuthorize("@ss.hasPermission('open:app:reset-secret')")
    public CommonResult<AppSecretRespVO> resetSecret(@RequestParam("id") Long id) {
        return success(appService.resetSecret(id));
    }

    @PutMapping("/update-status")
    @Operation(summary = "启用/禁用应用", description = "应用不允许删除，下线即禁用")
    @PreAuthorize("@ss.hasPermission('open:app:update-status')")
    public CommonResult<Boolean> updateStatus(@Valid @RequestBody AppStatusReqVO reqVO) {
        appService.updateStatus(reqVO);
        return success(true);
    }

}
