package com.deepway.adc.data.management.framework.rpc.vizadmin;

import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;

/**
 * admin API 网关 Feign 客户端（adc-gw，Bearer token 鉴权）
 *
 * <p>返回网关原始 JSON（保持 { code, msg, data } 结构），供 viz 标签树接口透传给前端。</p>
 */
@FeignClient(
        name = "vizAdminApiClient",
        url = "${adc.viz.admin-api-base:https://adc-gw-test.deepway-inc.com}",
        configuration = VizAdminApiFeignConfig.class
)
public interface VizAdminApiClient {

    /** 标签分类节点（tree） */
    @PostMapping("/admin-api/infra/tag-tree/nodes")
    JsonNode tagTreeNodes(@RequestBody JsonNode body);

    /** 分类下标签（分页） */
    @PostMapping("/admin-api/infra/tag-tree/tags/page")
    JsonNode tagTreeTagsPage(@RequestBody JsonNode body);
}
