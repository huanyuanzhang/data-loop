package com.deepway.adc.system.service.open;

import cn.hutool.core.collection.CollUtil;
import com.deepway.adc.system.controller.open.vo.authorization.AppServiceGroupGrantReqVO;
import com.deepway.adc.system.controller.open.vo.authorization.AppServiceGroupRespVO;
import com.deepway.adc.system.controller.open.vo.authorization.AppTenantGrantReqVO;
import com.deepway.adc.system.controller.open.vo.authorization.AppTenantRespVO;
import com.deepway.adc.system.dal.dataobject.open.AppServiceGroupDO;
import com.deepway.adc.system.dal.dataobject.open.AppTenantDO;
import com.deepway.adc.system.dal.dataobject.open.ServiceGroupDO;
import com.deepway.adc.system.repository.open.AppRepository;
import com.deepway.adc.system.repository.open.AppServiceGroupRepository;
import com.deepway.adc.system.repository.open.AppTenantRepository;
import com.deepway.adc.system.repository.open.ServiceGroupRepository;
import com.deepway.adc.system.service.open.support.OpenAuthCacheEvictor;
import com.deepway.adc.system.service.tenant.TenantService;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.validation.annotation.Validated;

import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;
import static com.deepway.adc.system.enums.ErrorCodeConstants.OPEN_APP_NOT_EXISTS;
import static com.deepway.adc.system.enums.ErrorCodeConstants.OPEN_AUTHORIZATION_EXISTS;
import static com.deepway.adc.system.enums.ErrorCodeConstants.OPEN_AUTHORIZATION_NOT_EXISTS;
import static com.deepway.adc.system.enums.ErrorCodeConstants.OPEN_SERVICE_GROUP_NOT_EXISTS;

/**
 * 开放平台授权管理服务实现
 */
@Slf4j
@Service
@Validated
public class AuthorizationServiceImpl implements AuthorizationService {

    @Resource
    private AppRepository appRepository;
    @Resource
    private ServiceGroupRepository serviceGroupRepository;
    @Resource
    private AppServiceGroupRepository appServiceGroupRepository;
    @Resource
    private AppTenantRepository appTenantRepository;
    @Resource
    private TenantService tenantService;
    @Resource
    private OpenAuthCacheEvictor openAuthCacheEvictor;

    @Override
    public void grantServiceGroup(AppServiceGroupGrantReqVO reqVO) {
        validateAppExists(reqVO.getAppId());
        validateGroupExists(reqVO.getGroupId());
        if (appServiceGroupRepository.getByAppIdAndGroupId(reqVO.getAppId(), reqVO.getGroupId()) != null) {
            throw exception(OPEN_AUTHORIZATION_EXISTS);
        }
        appServiceGroupRepository.grant(reqVO.getAppId(), reqVO.getGroupId(), reqVO.getExpireAt());
        // 授权集合变化，必须立即失效该应用的鉴权缓存，否则 TTL 内 adc-open 仍按旧集合放行
        openAuthCacheEvictor.evictByAppId(reqVO.getAppId());
        log.info("[grantServiceGroup] 服务组授权成功, appId={}, groupId={}", reqVO.getAppId(), reqVO.getGroupId());
    }

    @Override
    public void revokeServiceGroup(Long appId, Long groupId) {
        validateAppExists(appId);
        if (appServiceGroupRepository.getByAppIdAndGroupId(appId, groupId) == null) {
            throw exception(OPEN_AUTHORIZATION_NOT_EXISTS);
        }
        appServiceGroupRepository.revoke(appId, groupId);
        openAuthCacheEvictor.evictByAppId(appId);
        log.info("[revokeServiceGroup] 服务组撤销成功, appId={}, groupId={}", appId, groupId);
    }

    @Override
    public List<AppServiceGroupRespVO> listServiceGroups(Long appId) {
        validateAppExists(appId);
        List<AppServiceGroupDO> grants = appServiceGroupRepository.listByAppId(appId);
        if (CollUtil.isEmpty(grants)) {
            return Collections.emptyList();
        }
        // 批量解析服务组名称，避免循环单查
        Map<Long, String> groupNames = serviceGroupRepository.listByIds(
                        grants.stream().map(AppServiceGroupDO::getGroupId).distinct().collect(Collectors.toList()))
                .stream().collect(Collectors.toMap(ServiceGroupDO::getId, ServiceGroupDO::getName));
        return grants.stream().map(grant -> {
            AppServiceGroupRespVO vo = new AppServiceGroupRespVO();
            vo.setAppId(appId);
            vo.setGroupId(grant.getGroupId());
            vo.setGroupName(groupNames.get(grant.getGroupId()));
            vo.setExpireAt(grant.getExpireAt());
            vo.setCreator(grant.getCreator());
            vo.setCreateTime(grant.getCreateTime());
            vo.setUpdater(grant.getUpdater());
            vo.setUpdateTime(grant.getUpdateTime());
            return vo;
        }).collect(Collectors.toList());
    }

    @Override
    public void grantTenant(AppTenantGrantReqVO reqVO) {
        validateAppExists(reqVO.getAppId());
        // 迁入后与租户表同库，授权前校验租户合法性，避免写入不存在/已禁用/已过期的租户ID
        tenantService.validTenant(reqVO.getTenantId());
        if (appTenantRepository.getByAppIdAndTenantId(reqVO.getAppId(), reqVO.getTenantId()) != null) {
            throw exception(OPEN_AUTHORIZATION_EXISTS);
        }
        appTenantRepository.grant(reqVO.getAppId(), reqVO.getTenantId(), reqVO.getExpireAt());
        openAuthCacheEvictor.evictTenant(reqVO.getAppId(), reqVO.getTenantId());
        log.info("[grantTenant] 租户授权成功, appId={}, tenantId={}", reqVO.getAppId(), reqVO.getTenantId());
    }

    @Override
    public void revokeTenant(Long appId, Long tenantId) {
        validateAppExists(appId);
        if (appTenantRepository.getByAppIdAndTenantId(appId, tenantId) == null) {
            throw exception(OPEN_AUTHORIZATION_NOT_EXISTS);
        }
        appTenantRepository.revoke(appId, tenantId);
        // 不删缓存则兜底 TTL 内 adc-open 仍会放行该租户，撤销不再立即生效
        openAuthCacheEvictor.evictTenant(appId, tenantId);
        log.info("[revokeTenant] 租户撤销成功, appId={}, tenantId={}", appId, tenantId);
    }

    @Override
    public List<AppTenantRespVO> listTenants(Long appId) {
        validateAppExists(appId);
        List<AppTenantDO> grants = appTenantRepository.listByAppId(appId);
        return grants.stream().map(grant -> {
            AppTenantRespVO vo = new AppTenantRespVO();
            vo.setAppId(appId);
            vo.setTenantId(grant.getTenantId());
            vo.setExpireAt(grant.getExpireAt());
            vo.setCreator(grant.getCreator());
            vo.setCreateTime(grant.getCreateTime());
            vo.setUpdater(grant.getUpdater());
            vo.setUpdateTime(grant.getUpdateTime());
            return vo;
        }).collect(Collectors.toList());
    }

    private void validateAppExists(Long appId) {
        if (appRepository.getById(appId) == null) {
            throw exception(OPEN_APP_NOT_EXISTS);
        }
    }

    private void validateGroupExists(Long groupId) {
        if (serviceGroupRepository.getById(groupId) == null) {
            throw exception(OPEN_SERVICE_GROUP_NOT_EXISTS);
        }
    }

}
