package com.deepway.adc.system.service.open;

import com.deepway.adc.system.controller.open.vo.authorization.AppServiceGroupGrantReqVO;
import com.deepway.adc.system.controller.open.vo.authorization.AppServiceGroupRespVO;
import com.deepway.adc.system.controller.open.vo.authorization.AppTenantGrantReqVO;
import com.deepway.adc.system.controller.open.vo.authorization.AppTenantRespVO;

import java.util.List;

/**
 * 开放平台授权管理服务：应用与服务组、应用与租户两组授权关系。
 *
 * <p>与 adc-open 侧同名但职责完全不同：本服务只管授权关系的增删查，
 * 请求级的鉴权判定留在 adc-open。</p>
 */
public interface AuthorizationService {

    /**
     * 授予应用服务组权限，立即失效该应用鉴权缓存
     */
    void grantServiceGroup(AppServiceGroupGrantReqVO reqVO);

    /**
     * 撤销应用服务组权限，立即失效该应用鉴权缓存
     */
    void revokeServiceGroup(Long appId, Long groupId);

    /**
     * 查询应用已授权的服务组列表（含服务组名称）
     */
    List<AppServiceGroupRespVO> listServiceGroups(Long appId);

    /**
     * 授予应用租户权限。授权前校验租户合法性，变更后立即失效租户授权缓存
     */
    void grantTenant(AppTenantGrantReqVO reqVO);

    /**
     * 撤销应用租户权限，立即失效租户授权缓存
     */
    void revokeTenant(Long appId, Long tenantId);

    /**
     * 查询应用已授权的租户列表
     */
    List<AppTenantRespVO> listTenants(Long appId);

}
