package com.deepway.adc.system.controller.open;

import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.datapermission.core.annotation.DataPermission;
import com.deepway.adc.system.controller.open.vo.api.ApiRespVO;
import com.deepway.adc.system.controller.open.vo.servicegroup.ServiceGroupApiReqVO;
import com.deepway.adc.system.controller.open.vo.servicegroup.ServiceGroupPageReqVO;
import com.deepway.adc.system.controller.open.vo.servicegroup.ServiceGroupRespVO;
import com.deepway.adc.system.controller.open.vo.servicegroup.ServiceGroupSaveReqVO;
import com.deepway.adc.system.controller.open.vo.servicegroup.ServiceGroupStatusReqVO;
import com.deepway.adc.system.service.open.ServiceGroupService;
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
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

/**
 * 管理后台 - 开放平台服务组管理
 */
@Tag(name = "管理后台 - 开放平台服务组")
@RestController
@RequestMapping("/open/service-group")
@Validated
@DataPermission(enable = false)
public class ServiceGroupController {

    @Resource
    private ServiceGroupService serviceGroupService;

    @PostMapping("/create")
    @Operation(summary = "创建服务组")
    @PreAuthorize("@ss.hasPermission('open:service-group:create')")
    public CommonResult<Long> createGroup(@Valid @RequestBody ServiceGroupSaveReqVO reqVO) {
        return success(serviceGroupService.createGroup(reqVO));
    }

    @PutMapping("/update")
    @Operation(summary = "修改服务组")
    @PreAuthorize("@ss.hasPermission('open:service-group:update')")
    public CommonResult<Boolean> updateGroup(@Valid @RequestBody ServiceGroupSaveReqVO reqVO) {
        serviceGroupService.updateGroup(reqVO);
        return success(true);
    }

    @PutMapping("/update-status")
    @Operation(summary = "启用/禁用服务组",
            description = "服务组不允许删除，下线即禁用；禁用后组内 API 对所有应用立即不可调用")
    @PreAuthorize("@ss.hasPermission('open:service-group:update-status')")
    public CommonResult<Boolean> updateStatus(@Valid @RequestBody ServiceGroupStatusReqVO reqVO) {
        serviceGroupService.updateStatus(reqVO);
        return success(true);
    }

    @GetMapping("/get")
    @Operation(summary = "服务组详情")
    @Parameter(name = "id", description = "服务组主键", example = "1024", required = true)
    @PreAuthorize("@ss.hasPermission('open:service-group:query')")
    public CommonResult<ServiceGroupRespVO> getGroup(@RequestParam("id") Long id) {
        return success(serviceGroupService.getGroup(id));
    }

    @PostMapping("/page")
    @Operation(summary = "服务组分页")
    @PreAuthorize("@ss.hasPermission('open:service-group:query')")
    public CommonResult<PageResult<ServiceGroupRespVO>> pageGroups(@Valid @RequestBody ServiceGroupPageReqVO reqVO) {
        return success(serviceGroupService.pageGroups(reqVO));
    }

    @PostMapping("/add-api")
    @Operation(summary = "向服务组添加 API")
    @PreAuthorize("@ss.hasPermission('open:service-group:add-api')")
    public CommonResult<Boolean> addApiToGroup(@Valid @RequestBody ServiceGroupApiReqVO reqVO) {
        serviceGroupService.addApiToGroup(reqVO);
        return success(true);
    }

    @DeleteMapping("/remove-api")
    @Operation(summary = "从服务组移除 API")
    @Parameters({
            @Parameter(name = "groupId", description = "服务组主键", example = "1024", required = true),
            @Parameter(name = "apiId", description = "API 主键", example = "2048", required = true),
    })
    @PreAuthorize("@ss.hasPermission('open:service-group:remove-api')")
    public CommonResult<Boolean> removeApiFromGroup(@RequestParam("groupId") Long groupId,
                                                    @RequestParam("apiId") Long apiId) {
        serviceGroupService.removeApiFromGroup(groupId, apiId);
        return success(true);
    }

    @GetMapping("/api-list")
    @Operation(summary = "服务组下的 API 列表")
    @Parameter(name = "groupId", description = "服务组主键", example = "1024", required = true)
    @PreAuthorize("@ss.hasPermission('open:service-group:query')")
    public CommonResult<List<ApiRespVO>> listApisByGroup(@RequestParam("groupId") Long groupId) {
        return success(serviceGroupService.listApisByGroup(groupId));
    }

}
