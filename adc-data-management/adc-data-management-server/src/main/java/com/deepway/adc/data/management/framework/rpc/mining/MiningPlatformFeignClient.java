package com.deepway.adc.data.management.framework.rpc.mining;

import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;

/**
 * 挖掘平台 Feign 客户端
 *
 */
@FeignClient(name = "adc-data-mining")
public interface MiningPlatformFeignClient {

    /**
     * 查询挖掘任务最新轮次情况
     *
     * @param id 挖掘任务 ID
     */
    @GetMapping("/admin-api/mining/miningTask/get/latestRound")
    MiningPlatformResult<MiningLatestRoundResp> getLatestRound(@RequestParam("id") Long id);

    /**
     * 分页查询挖掘任务指定轮次的 clip 编号列表。
     * 不传 roundNo 时返回全部数据。
     *
     * @param id       挖掘任务 ID
     * @param roundNo  轮次号（可选）
     * @param pageNum  页码（从 1 开始）
     * @param pageSize 每页大小
     */
    @GetMapping("/admin-api/mining/miningTask/get/clips")
    MiningPlatformResult<MiningClipPageResp> pageMiningTaskClips(
            @RequestParam("id") Long id,
            @RequestParam(value = "roundNo", required = false) Integer roundNo,
            @RequestParam("pageNum") Integer pageNum,
            @RequestParam("pageSize") Integer pageSize);

    /**
     * 分页查询挖掘任务列表。
     *
     * @param status   任务状态过滤（如 DONE / SUCCESS），不传不过滤
     * @param keyword  关键字（任务名称/编号模糊）
     * @param creator  创建人
     * @param pageNum  页码（从 1 开始）
     * @param pageSize 每页大小
     */
    @GetMapping("/admin-api/mining/miningTask/page")
    MiningPlatformResult<MiningTaskPageResp> pageMiningTasks(
            @RequestParam(value = "status", required = false) String status,
            @RequestParam(value = "keyword", required = false) String keyword,
            @RequestParam(value = "creator", required = false) String creator,
            @RequestParam("pageNum") Integer pageNum,
            @RequestParam("pageSize") Integer pageSize);

}
