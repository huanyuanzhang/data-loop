package com.deepway.adc.data.management.controller.admin.trigger;

import com.deepway.adc.data.management.controller.admin.trigger.vo.TriggerDataPageReqVO;
import com.deepway.adc.data.management.controller.admin.trigger.vo.TriggerDataRespVO;
import com.deepway.adc.data.management.service.trigger.TriggerDataService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.tenant.core.aop.TenantIgnore;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.annotation.security.PermitAll;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

/**
 * 管理后台 - 触发数据
 */
@Tag(name = "管理后台 - 触发数据")
@RestController
@RequestMapping("/data/trigger")
@Validated
@RequiredArgsConstructor
public class TriggerDataController {

    private final TriggerDataService triggerDataService;

    @GetMapping("/page")
    @Operation(summary = "分页查询触发数据")
    public CommonResult<PageResult<TriggerDataRespVO>> getTriggerDataPage(@Valid TriggerDataPageReqVO reqVO) {
        return success(triggerDataService.getTriggerDataPage(reqVO));
    }

}
