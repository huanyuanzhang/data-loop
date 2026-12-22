package com.deepway.adc.data.management.service.viz;

import com.deepway.adc.data.management.framework.rpc.vizadmin.VizAdminApiClient;
import com.deepway.adc.data.management.framework.viz.config.VizProperties;
import com.deepway.adc.framework.common.exception.ServiceException;
import com.fasterxml.jackson.databind.JsonNode;
import feign.FeignException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

/**
 * admin API 网关代理服务
 *
 * <p>将前端请求代理转发到第三方管理网关（adc-gw），透传入参并附加鉴权头，
 * 让前端免于处理跨域、也免于在浏览器侧暴露 token。</p>
 */
@Service
@Slf4j
@RequiredArgsConstructor
public class VizAdminProxyService {

    private final VizAdminApiClient vizAdminApiClient;
    private final VizProperties vizProperties;

    /** POST /admin-api/data/viz/admin/tag-tree/nodes 标签分类节点 */
    public JsonNode proxyTagTreeNodes(JsonNode body) {
        return proxy("标签分类节点查询", () -> vizAdminApiClient.tagTreeNodes(body == null ? emptyBody() : body));
    }

    /** POST /admin-api/data/viz/admin/tag-tree/tags/page 分类下标签 */
    public JsonNode proxyTagTreeTagsPage(JsonNode body) {
        return proxy("标签分页查询", () -> vizAdminApiClient.tagTreeTagsPage(body == null ? emptyBody() : body));
    }

    private interface Call {
        JsonNode invoke();
    }

    private JsonNode proxy(String action, Call call) {
        if (!vizProperties.adminApiConfigured()) {
            throw new ServiceException(503, "ADMIN_API_TOKEN 未配置");
        }
        try {
            return call.invoke();
        } catch (FeignException e) {
            // 网关一般在业务层用 code 表达错误、HTTP 恒为 200；HTTP 非 2xx 属于链路层异常
            log.warn("[proxy][{} 失败 status={}]", action, e.status());
            throw new ServiceException(502, "admin 网关请求失败: " + e.status());
        }
    }

    private static JsonNode emptyBody() {
        return com.fasterxml.jackson.databind.node.JsonNodeFactory.instance.objectNode();
    }
}
