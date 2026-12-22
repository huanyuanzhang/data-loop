package com.deepway.adc.system.api.open;

import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.datapermission.core.annotation.DataPermission;
import com.deepway.adc.framework.tenant.core.aop.TenantIgnore;
import com.deepway.adc.system.api.open.dto.OpenAppCredentialRespDTO;
import com.deepway.adc.system.service.open.OpenQueryService;
import jakarta.annotation.Resource;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.RestController;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

@RestController // 提供 RESTful API 接口，给 Feign 调用
@Validated
// adc-open 未引入多租户 starter，Feign 请求不带 tenant-id 头，类级标注使其全部 URL 进入租户忽略集合
@TenantIgnore
// 开放平台元数据无部门与用户归属，显式关闭数据权限，对齐 AdminUserApiImpl 的既有先例
@DataPermission(enable = false)
public class OpenAppApiImpl implements OpenAppApi {

    @Resource
    private OpenQueryService openQueryService;

    @Override
    public CommonResult<OpenAppCredentialRespDTO> getAppByAppKey(String appKey) {
        return success(openQueryService.getAppCredential(appKey));
    }

}
