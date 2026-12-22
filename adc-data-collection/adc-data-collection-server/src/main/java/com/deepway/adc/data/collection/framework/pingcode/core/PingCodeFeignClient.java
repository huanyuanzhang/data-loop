package com.deepway.adc.data.collection.framework.pingcode.core;

import com.deepway.adc.data.collection.framework.pingcode.config.PingCodeFeignConfig;
import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;

import java.util.List;

/**
 * PingCode REST API Feign 客户端。
 */
@FeignClient(
        name = "collectionPingCodeFeignClient",
        url = "${adc.pingcode.base-url:https://pingcode.deepway.com/open}",
        configuration = PingCodeFeignConfig.class
)
public interface PingCodeFeignClient {

    @GetMapping("/v1/project/work_items")
    Object listAllWorkItems(@RequestParam("project_ids") String projectIds,
                            @RequestParam("created_between") String createdBetween,
                            @RequestParam("page_index") Integer pageIndex,
                            @RequestParam("page_size") Integer pageSize);

    @GetMapping("/v1/project/work_item/types")
    Object getWorkItemsTypes(@RequestParam("project_id") String projectId);

    @GetMapping("/v1/project/work_item/properties")
    Object getWorkItemsProperties(@RequestParam("project_id") String projectId,
                                  @RequestParam("work_item_type_id") String workItemTypeId);

    @GetMapping("/v1/project/projects/{project_id}/members")
    PingCodePageResult<ProjectMemberResp> listProjectMembers(@PathVariable("project_id") String projectId,
                                                             @RequestParam("page_index") Integer pageIndex,
                                                             @RequestParam("page_size") Integer pageSize);

    @GetMapping("/v1/project/work_items/{work_item_id}")
    ProjectWorkItemResp getWorkItem(@PathVariable("work_item_id") String workItemId);

    @GetMapping("/v1/project/work_items")
    PingCodePageResult<PingCodeWorkItemResp> listWorkItems(@RequestParam("project_ids") String projectIds,
                                                           @RequestParam(value = "identifier", required = false) String identifier,
                                                           @RequestParam("page_index") Integer pageIndex,
                                                           @RequestParam("page_size") Integer pageSize);

    @PostMapping("/v1/project/work_items")
    ProjectWorkItemResp createBug(@RequestBody WorkItemReq workItemReq);

    @PatchMapping("/v1/project/work_items/{work_item_id}")
    ProjectWorkItemResp patchWorkItem(@PathVariable("work_item_id") String workItemId,
                                      @RequestBody WorkItemReq workItemReq);

    @GetMapping("/v1/project/work_items/{work_item_id}/transition_histories")
    PingCodeResult<List<TransitionHistoryResp>> getTransitionHistories(@PathVariable("work_item_id") String workItemId,
                                                                       @RequestParam("page_index") Integer pageIndex,
                                                                       @RequestParam("page_size") Integer pageSize);

}
