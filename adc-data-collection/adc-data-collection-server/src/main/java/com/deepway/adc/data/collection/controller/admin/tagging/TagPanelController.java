package com.deepway.adc.data.collection.controller.admin.tagging;

import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagPanelReqVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagPanelRespVO;
import com.deepway.adc.data.collection.service.tagging.TagPanelService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.tenant.core.aop.TenantIgnore;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.annotation.Resource;
import jakarta.annotation.security.PermitAll;
import jakarta.validation.Valid;
import lombok.extern.slf4j.Slf4j;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

/**
 * 管理后台 - 打标面板。按 vehicleNo + bizDate 跨进行中计划合并去重返回标签面板。
 *
 * <p>类位于 controller.admin 包下，由 RequestMappingHandlerMapping 自动添加 /admin-api 前缀，
 * 类上 @RequestMapping 只写业务路径。</p>
 */
@Tag(name = "管理后台 - 打标面板")
@RestController
@RequestMapping("/collection/tagging")
@Validated
@Slf4j
public class TagPanelController {

    @Resource
    private TagPanelService tagPanelService;

    @PostMapping("/panel")
    @PermitAll
    @TenantIgnore
    @Operation(summary = "按车辆 + 业务日期查询打标面板",
            description = "跨进行中计划（plan_status=2）合并去重，相同 (tagCode, tagValue) 按 sort_order、plan_id、id 升序保留首条。无命中计划返回空面板。bizDate 格式 yyyyMMdd。")
    public CommonResult<TagPanelRespVO> getPanel(@Valid @RequestBody TagPanelReqVO reqVO) {
        return success(tagPanelService.getPanel(reqVO.getVehicleNo(), reqVO.getBizDate()));
    }
}
