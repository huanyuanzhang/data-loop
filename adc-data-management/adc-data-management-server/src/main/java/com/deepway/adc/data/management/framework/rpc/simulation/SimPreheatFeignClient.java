package com.deepway.adc.data.management.framework.rpc.simulation;

import com.deepway.adc.data.management.framework.rpc.simulation.SimPreheatFeignConfig;
import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;

/**
 * 仿真平台预热接口 Feign 客户端
 */
@FeignClient(
        name = "logsim-platform",
        url = "${adc.data.biz.sim-preheat-base-url:}",
        configuration = SimPreheatFeignConfig.class
)
public interface SimPreheatFeignClient {

    /**
     * 触发数据集版本预热（返回预热任务对象，与状态查询接口同一结构）
     */
    @PostMapping("/logsim/preheat/datasets")
    SimPreheatResult<SimPreheatStatusResp> preheatDataset(@RequestBody SimPreheatTriggerReq req);

    /**
     * 查询数据集版本预热任务状态
     */
    @GetMapping("/logsim/preheat/datasets")
    SimPreheatResult<SimPreheatStatusResp> getPreheatStatus(@RequestParam("datasetNo") String datasetNo,
                                                            @RequestParam("versionNo") String versionNo);

    /**
     * 游标分页查询版本下各 clip 及 GT 的预热状态明细（nextCursor 为 null 时取完）
     */
    @GetMapping("/logsim/preheat/datasets/clips")
    SimPreheatResult<SimPreheatClipPageResp> getPreheatClips(@RequestParam("datasetNo") String datasetNo,
                                                             @RequestParam("versionNo") String versionNo,
                                                             @RequestParam(value = "cursor", required = false) Long cursor,
                                                             @RequestParam(value = "limit", defaultValue = "100") Integer limit);

}
