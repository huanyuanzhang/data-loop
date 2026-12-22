package com.deepway.adc.system.controller.open;

import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.datapermission.core.annotation.DataPermission;
import com.deepway.adc.system.controller.open.vo.authorization.AppServiceGroupGrantReqVO;
import com.deepway.adc.system.controller.open.vo.authorization.AppServiceGroupRespVO;
import com.deepway.adc.system.controller.open.vo.authorization.AppTenantGrantReqVO;
import com.deepway.adc.system.controller.open.vo.authorization.AppTenantRespVO;
import com.deepway.adc.system.service.open.AuthorizationService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.Parameters;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.annotation.Resource;
import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

/**
 * 管理后台 - 开放平台授权管理：应用与服务组、应用与租户两组授权关系
 */
@Tag(name = "管理后台 - 开放平台授权")
@RestController
@RequestMapping("/open/authorization")
@Validated
@DataPermission(enable = false)
public class AuthorizationController {

    @Resource
    private AuthorizationService authorizationService;

    @PostMapping("/app-service-group/grant")
    @Operation(summary = "授予应用服务组权限")
    @PreAuthorize("@ss.hasPermission('open:authorization:grant-service-group')")
    public CommonResult<Boolean> grantServiceGroup(@Valid @RequestBody AppServiceGroupGrantReqVO reqVO) {
        authorizationService.grantServiceGroup(reqVO);
        return success(true);
    }

    @DeleteMapping("/app-service-group/revoke")
    @Operation(summary = "撤销应用服务组权限")
    @Parameters({
            @Parameter(name = "appId", description = "应用主键", example = "1024", required = true),
            @Parameter(name = "groupId", description = "服务组主键", example = "2048", required = true),
    })
    @PreAuthorize("@ss.hasPermission('open:authorization:revoke-service-group')")
    public CommonResult<Boolean> revokeServiceGroup(@RequestParam("appId") Long appId,
                                                    @RequestParam("groupId") Long groupId) {
        authorizationService.revokeServiceGroup(appId, groupId);
        return success(true);
    }

    @GetMapping("/app-service-group/list")
    @Operation(summary = "应用已授权的服务组列表")
    @Parameter(name = "appId", description = "应用主键", example = "1024", required = true)
    @PreAuthorize("@ss.hasPermission('open:authorization:query-service-group')")
    public CommonResult<List<AppServiceGroupRespVO>> listServiceGroups(@RequestParam("appId") Long appId) {
        return success(authorizationService.listServiceGroups(appId));
    }

    @PostMapping("/app-tenant/grant")
    @Operation(summary = "授予应用租户权限", description = "授权前校验租户合法性")
    @PreAuthorize("@ss.hasPermission('open:authorization:grant-tenant')")
    public CommonResult<Boolean> grantTenant(@Valid @RequestBody AppTenantGrantReqVO reqVO) {
        authorizationService.grantTenant(reqVO);
        return success(true);
    }

    @DeleteMapping("/app-tenant/revoke")
    @Operation(summary = "撤销应用租户权限")
    @Parameters({
            @Parameter(name = "appId", description = "应用主键", example = "1024", required = true),
            @Parameter(name = "tenantId", description = "租户ID", example = "1", required = true),
    })
    @PreAuthorize("@ss.hasPermission('open:authorization:revoke-tenant')")
    public CommonResult<Boolean> revokeTenant(@RequestParam("appId") Long appId,
                                              @RequestParam("tenantId") Long tenantId) {
        authorizationService.revokeTenant(appId, tenantId);
        return success(true);
    }

    @GetMapping("/app-tenant/list")
    @Operation(summary = "应用已授权的租户列表")
    @Parameter(name = "appId", description = "应用主键", example = "1024", required = true)
    @PreAuthorize("@ss.hasPermission('open:authorization:query-tenant')")
    public CommonResult<List<AppTenantRespVO>> listTenants(@RequestParam("appId") Long appId) {
        return success(authorizationService.listTenants(appId));
    }

}
