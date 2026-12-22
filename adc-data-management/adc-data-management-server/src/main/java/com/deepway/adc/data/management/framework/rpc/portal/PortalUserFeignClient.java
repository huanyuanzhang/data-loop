package com.deepway.adc.data.management.framework.rpc.portal;

import com.deepway.adc.framework.common.pojo.CommonResult;
import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;

import java.util.Collection;
import java.util.List;

/**
 * Portal 系统服务 Feign 客户端（用户信息）
 */
@FeignClient(name = "adc-portal")
public interface PortalUserFeignClient {

    /**
     * 根据用户 ID 列表批量获取用户信息
     *
     * @param ids 用户 ID 集合
     */
    @GetMapping("/rpc-api/system/user/list")
    CommonResult<List<PortalUserResp>> getUserList(@RequestParam("ids") Collection<Long> ids);

}
