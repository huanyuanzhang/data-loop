package com.deepway.adc.data.management.controller.admin.bos;

import com.deepway.adc.data.management.controller.admin.bos.vo.BosEventNotificationReqVO;
import com.deepway.adc.data.management.service.bos.BosEventService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.tenant.core.aop.TenantIgnore;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.annotation.security.PermitAll;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

/**
 * BOS 事件通知 Webhook
 *
 * @see <a href="https://cloud.baidu.com/doc/BOS/s/mkkp8dyb8">推送事件消息</a>
 */
@Tag(name = "管理后台 - 数据入湖 BOS 事件")
@RestController
@RequestMapping("/data/bos")
@Validated
@RequiredArgsConstructor
public class BosEventController {

    private final BosEventService bosEventService;

    /**
     * todo 旧接口临时保留 后续删除
     * @param reqVO
     * @return
     */
    @PostMapping("/event")
    @Operation(summary = "接收 BOS 事件通知")
    @PermitAll
    @TenantIgnore
    public CommonResult<Boolean> receiveEvent(@Valid @RequestBody BosEventNotificationReqVO reqVO) {
        bosEventService.handleSliceNotification(reqVO);
        return success(true);
    }

    @PostMapping("/event/slice")
    @Operation(summary = "接收切片数据 BOS 事件通知")
    @PermitAll
    @TenantIgnore
    public CommonResult<Boolean> receiveSliceEvent(@Valid @RequestBody BosEventNotificationReqVO reqVO) {
        bosEventService.handleSliceNotification(reqVO);
        return success(true);
    }

    @PostMapping("/event/raw")
    @Operation(summary = "接收原始数据 BOS 事件通知")
    @PermitAll
    @TenantIgnore
    public CommonResult<Boolean> receiveRawEvent(@Valid @RequestBody BosEventNotificationReqVO reqVO) {
        bosEventService.handleRawNotification(reqVO);
        return success(true);
    }

    @PostMapping("/event/raw/collect")
    @Operation(summary = "接收数采原始数据 BOS 事件通知")
    @PermitAll
    @TenantIgnore
    public CommonResult<Boolean> receiveRawCollectEvent(@Valid @RequestBody BosEventNotificationReqVO reqVO) {
        bosEventService.handleRawCollectNotification(reqVO);
        return success(true);
    }

    @PostMapping("/event/raw/test")
    @Operation(summary = "接收测试车原始数据 BOS 事件通知")
    @PermitAll
    @TenantIgnore
    public CommonResult<Boolean> receiveRawTestEvent(@Valid @RequestBody BosEventNotificationReqVO reqVO) {
        bosEventService.handleRawTestNotification(reqVO);
        return success(true);
    }

}
