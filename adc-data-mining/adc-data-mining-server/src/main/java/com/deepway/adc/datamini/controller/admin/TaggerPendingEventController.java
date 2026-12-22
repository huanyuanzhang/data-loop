package com.deepway.adc.datamini.controller.admin;

import com.deepway.adc.datamini.controller.vo.tagger.TaggerPendingEventRespVO;
import com.deepway.adc.datamini.dal.dataobject.TaggerPendingEventDO;
import com.deepway.adc.datamini.service.tagger.TaggerPendingEventService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.BeanUtils;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.stream.Collectors;

/**
 * 待处理事件管理控制器（统一前缀 /adc-data-mining/admin-api/taggerPendingEvent）
 * <p>
 * 提供隔离事件（QUARANTINED）的查询与授权重放入口（设计文档 §12 / P0-04 / P0-06）：
 * 回调暂无法关联 run_ref、或 ClipCreated 超落库等待窗口仍不可见的事件被隔离留痕，
 * 由运维研判后授权重放，重置为 WAITING 交重处理调度器再次驱动（链路幂等）。
 */
@Tag(name = "Tagger 待处理事件（隔离与重放）")
@RestController
@RequestMapping("/taggerPendingEvent")
@RequiredArgsConstructor
public class TaggerPendingEventController {

    private final TaggerPendingEventService pendingEventService;

    @Operation(summary = "查询隔离事件（QUARANTINED）：超过等待窗口/未知类型被隔离、需人工研判的待处理事件")
    @GetMapping("/quarantined/list")
    public CommonResult<List<TaggerPendingEventRespVO>> listQuarantined(
            @Parameter(description = "返回条数上限") @RequestParam(value = "limit", defaultValue = "100") int limit) {
        List<TaggerPendingEventRespVO> rows = pendingEventService.listQuarantined(limit).stream()
                .map(TaggerPendingEventController::toRespVO)
                .collect(Collectors.toList());
        return CommonResult.success(rows);
    }

    @Operation(summary = "授权重放隔离事件：重置为 WAITING（回调事件不刷新等待窗口，下次调度直接转手动入账；"
            + "其余类型给予新的等待窗口），由重处理调度器再次驱动（链路幂等）")
    @PostMapping("/replay")
    public CommonResult<Boolean> replay(
            @Parameter(description = "待处理事件 ID") @RequestParam("id") Long id) {
        return CommonResult.success(pendingEventService.replayQuarantined(id));
    }

    private static TaggerPendingEventRespVO toRespVO(TaggerPendingEventDO event) {
        TaggerPendingEventRespVO vo = new TaggerPendingEventRespVO();
        BeanUtils.copyProperties(event, vo);
        return vo;
    }
}
