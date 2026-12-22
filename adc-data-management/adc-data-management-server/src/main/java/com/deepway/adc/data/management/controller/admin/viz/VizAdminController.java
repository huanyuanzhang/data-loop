package com.deepway.adc.data.management.controller.admin.viz;

import com.deepway.adc.data.management.service.viz.VizAdminProxyService;
import com.fasterxml.jackson.databind.JsonNode;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.annotation.security.PermitAll;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * admin API 网关代理控制器（标签树）
 *
 * <p>将前端请求代理转发到第三方管理网关（adc-gw），透传入参并附加鉴权头。
 * 返回网关原始 JSON（保持 { code, msg, data } 结构，不做 CommonResult 包装，
 * 前端按网关契约解析）。</p>
 */
@Tag(name = "可视化 - admin 标签树代理")
@RestController
@RequestMapping("/data/viz/admin/tag-tree")
@PermitAll
@RequiredArgsConstructor
public class VizAdminController {

    private final VizAdminProxyService vizAdminProxyService;

    @PostMapping("/nodes")
    @Operation(summary = "标签分类节点（透传 adc-gw /admin-api/infra/tag-tree/nodes）")
    public JsonNode proxyTagTreeNodes(@RequestBody(required = false) JsonNode body) {
        return vizAdminProxyService.proxyTagTreeNodes(body);
    }

    @PostMapping("/tags/page")
    @Operation(summary = "分类下标签（透传 adc-gw /admin-api/infra/tag-tree/tags/page）")
    public JsonNode proxyTagTreeTagsPage(@RequestBody(required = false) JsonNode body) {
        return vizAdminProxyService.proxyTagTreeTagsPage(body);
    }
}
