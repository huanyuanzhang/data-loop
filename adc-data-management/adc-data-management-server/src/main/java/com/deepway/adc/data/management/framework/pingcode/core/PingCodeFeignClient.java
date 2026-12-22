package com.deepway.adc.data.management.framework.pingcode.core;

import com.deepway.adc.data.management.framework.pingcode.config.PingCodeFeignConfig;
import feign.FeignException;
import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.retry.annotation.Backoff;
import org.springframework.retry.annotation.Retryable;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;

import java.util.List;
/**
 * PingCode REST API Feign 客户端
 */
@FeignClient(
        name = "pingCodeFeignClient",
        url = "${adc.pingcode.base-url:https://pingcode.deepway.com/open}",
        configuration = PingCodeFeignConfig.class
)
public interface PingCodeFeignClient {

    /**
     * 查询指定项目一段时间内的工作项。
     *
     * @param includeDeleted 是否包含已删除的工作项（为 true 时已删除项会以 is_deleted=1 一并返回）
     */
    @GetMapping("/v1/project/work_items")
    Object listAllWorkItems(@RequestParam("project_ids") String projectIds,
                            @RequestParam("created_between") String createdBetween,
                            @RequestParam(value = "include_deleted", required = false) Boolean includeDeleted,
                            @RequestParam("page_index") Integer pageIndex,
                            @RequestParam("page_size") Integer pageSize);

    /**
     * 查询项目工作项类型
     */
    @GetMapping("/v1/project/work_item/types")
    Object getWorkItemsTypes(@RequestParam("project_id") String projectId);

    /**
     * 查询指定项目下的所有工作项属性
     */
    @GetMapping("/v1/project/work_item/properties")
    Object getWorkItemsProperties(@RequestParam("project_id") String projectId,
                                  @RequestParam("work_item_type_id") String workItemTypeId);

    /**
     * 获取单个工作项详情
     */
    @GetMapping("/v1/project/work_items/{work_item_id}")
    ProjectWorkItemResp getWorkItem(@PathVariable("work_item_id") String workItemId);

    /**
     * 分页查询工作项列表（支持按 identifier 精确过滤）
     */
    @Retryable(retryFor = FeignException.FeignServerException.class,
            maxAttempts = 4,
            backoff = @Backoff(delay = 1000, multiplier = 2))
    @GetMapping("/v1/project/work_items")
    PingCodePageResult<PingCodeWorkItemResp> listWorkItems(@RequestParam("project_ids") String projectIds,
                                                           @RequestParam(value = "identifier", required = false) String identifier,
                                                           @RequestParam("page_index") Integer pageIndex,
                                                           @RequestParam("page_size") Integer pageSize);

    /**
     * 更新工作项
     */
    @PatchMapping("/v1/project/work_items/{work_item_id}")
    ProjectWorkItemResp patchWorkItem(@PathVariable("work_item_id") String workItemId,
                                      @RequestBody WorkItemReq workItemReq);

    /**
     * 创建工作项
     */
    @PostMapping("/v1/project/work_items")
    ProjectWorkItemResp createWorkItem(@RequestBody WorkItemReq request);

    /**
     * 查询工作项流转历史
     */
    @GetMapping("/v1/project/work_items/{work_item_id}/transition_histories")
    PingCodeResult<List<TransitionHistoryResp>> getTransitionHistories(@PathVariable("work_item_id") String workItemId,
                                                                       @RequestParam("page_index") Integer pageIndex,
                                                                       @RequestParam("page_size") Integer pageSize);

}
