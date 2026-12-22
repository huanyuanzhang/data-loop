package com.deepway.adc.data.management.controller.admin.pingcode;

import com.deepway.adc.data.management.controller.admin.pingcode.vo.AutoSlicePingCodeReqVO;
import com.deepway.adc.data.management.controller.admin.pingcode.vo.AutoSlicePingCodeRespVO;
import com.deepway.adc.data.management.controller.admin.pingcode.vo.AutoSliceRetryReqVO;
import com.deepway.adc.data.management.service.datajob.RtTaskEventService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.annotation.Resource;
import jakarta.validation.Valid;
import org.springframework.context.annotation.Lazy;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

/**
 * 管理后台 - 自动切片手动重试
 */
@Tag(name = "管理后台 - 自动切片手动重试")
@RestController
@RequestMapping("/data/auto-slice")
@Validated
public class AutoSliceController {

    @Lazy
    @Resource
    private RtTaskEventService rtTaskEventService;

    @PostMapping("/retry")
    @Operation(summary = "根据 PingCode 编号手动重试：查询 PingCode 更新或创建 rt_task_events 并下发切片任务")
    public CommonResult<String> retryByIdentifiers(@Valid @RequestBody AutoSliceRetryReqVO reqVO) {
        String result = rtTaskEventService.retryByIdentifiers(reqVO.getIdentifiers());
        return success(result);
    }

    @PostMapping("/update-or-create")
    @Operation(summary = "更新或创建 PingCode 工作项：更新问题发生时间，或复制源工作项创建新的")
    public CommonResult<AutoSlicePingCodeRespVO> updateOrCreatePingCode(@Valid @RequestBody AutoSlicePingCodeReqVO reqVO) {
        AutoSlicePingCodeRespVO resp = rtTaskEventService.updateOrCreatePingCode(
                reqVO.getIdentifier(), reqVO.getIssueTime(),
                reqVO.getTimeDeviationSeconds(), reqVO.getCreateNew());
        return success(resp);
    }
}
