package com.deepway.adc.system.service.open;

import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.common.util.object.BeanUtils;
import com.deepway.adc.system.api.open.dto.OpenApiRouteRespDTO;
import com.deepway.adc.system.api.open.dto.OpenAppCredentialRespDTO;
import com.deepway.adc.system.api.open.dto.OpenCatalogApiDetailRespDTO;
import com.deepway.adc.system.api.open.dto.OpenCatalogApiPageReqDTO;
import com.deepway.adc.system.api.open.dto.OpenCatalogApiRespDTO;
import com.deepway.adc.system.api.open.dto.OpenCatalogGroupRespDTO;
import com.deepway.adc.system.dal.dataobject.open.ApiDO;
import com.deepway.adc.system.dal.dataobject.open.ApiServiceGroupDO;
import com.deepway.adc.system.dal.dataobject.open.ServiceGroupDO;
import com.deepway.adc.system.repository.open.ApiRepository;
import com.deepway.adc.system.repository.open.ApiServiceGroupRepository;
import com.deepway.adc.system.repository.open.AppRepository;
import com.deepway.adc.system.repository.open.AppServiceGroupRepository;
import com.deepway.adc.system.repository.open.AppTenantRepository;
import com.deepway.adc.system.repository.open.ServiceGroupRepository;
import com.deepway.adc.system.repository.open.query.PublishedApiPageQuery;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.validation.annotation.Validated;

import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * 开放平台对外查询服务实现，DO 不出本类
 */
@Slf4j
@Service
@Validated
public class OpenQueryServiceImpl implements OpenQueryService {

    @Resource
    private AppRepository appRepository;
    @Resource
    private ApiRepository apiRepository;
    @Resource
    private ServiceGroupRepository serviceGroupRepository;
    @Resource
    private ApiServiceGroupRepository apiServiceGroupRepository;
    @Resource
    private AppServiceGroupRepository appServiceGroupRepository;
    @Resource
    private AppTenantRepository appTenantRepository;

    @Override
    public OpenAppCredentialRespDTO getAppCredential(String appKey) {
        // 查不到返回 null，由 adc-open 折算为「应用无效」，不在此抛 OPEN_APP_NOT_EXISTS
        return BeanUtils.toBean(appRepository.getByAppKey(appKey), OpenAppCredentialRespDTO.class);
    }

    @Override
    public List<OpenApiRouteRespDTO> listApiRoute(Long appId) {
        // 有效授权 → 启用中的服务组 → 组内已发布 API。三步聚合在 portal 一侧完成，
        // adc-open 重建鉴权缓存时只需 1 次 RPC，不必感知关联表结构
        List<Long> groupIds = serviceGroupRepository
                .listEnabledByIds(appServiceGroupRepository.listEffectiveGroupIds(appId))
                .stream()
                .map(ServiceGroupDO::getId)
                .collect(Collectors.toList());
        return BeanUtils.toBean(apiRepository.listPublishedByGroupIds(groupIds), OpenApiRouteRespDTO.class);
    }

    @Override
    public Boolean isTenantAuthorized(Long appId, Long tenantId) {
        return appTenantRepository.isTenantAuthorized(appId, tenantId);
    }

    @Override
    public PageResult<OpenCatalogApiRespDTO> pagePublishedCatalog(OpenCatalogApiPageReqDTO pageReqDTO) {
        PageResult<ApiDO> page = apiRepository.pagePublished(BeanUtils.toBean(pageReqDTO, PublishedApiPageQuery.class));
        Map<Long, List<Long>> groupIdsByApiId = groupIdsByApiId(page.getList());
        List<OpenCatalogApiRespDTO> list = page.getList().stream().map(api -> {
            OpenCatalogApiRespDTO dto = BeanUtils.toBean(api, OpenCatalogApiRespDTO.class);
            dto.setGroupIds(groupIdsByApiId.getOrDefault(api.getId(), Collections.emptyList()));
            return dto;
        }).collect(Collectors.toList());
        return new PageResult<>(list, page.getTotal());
    }

    @Override
    public List<OpenCatalogGroupRespDTO> listPublishedGroups() {
        // 只暴露含已发布 API 的启用服务组，空组与禁用组在门户导航里没有意义
        Map<Long, Long> countByGroup = groupIdsByApiId(apiRepository.listPublished()).values().stream()
                .flatMap(List::stream)
                .collect(Collectors.groupingBy(Function.identity(), Collectors.counting()));
        List<ServiceGroupDO> groups = serviceGroupRepository.listEnabledByIds(countByGroup.keySet());
        groups.sort(Comparator.comparing(ServiceGroupDO::getId));
        return groups.stream().map(group -> {
            OpenCatalogGroupRespDTO dto = new OpenCatalogGroupRespDTO();
            dto.setId(group.getId());
            dto.setName(group.getName());
            dto.setApiCount(countByGroup.get(group.getId()).intValue());
            return dto;
        }).collect(Collectors.toList());
    }

    @Override
    public OpenCatalogApiDetailRespDTO getPublishedCatalogDetail(String apiCode) {
        // 查不到返回 null，由 adc-open 折算为「API 不存在或未发布」，与 getAppCredential 的取舍一致
        ApiDO api = apiRepository.getPublishedByApiCode(apiCode);
        if (api == null) {
            return null;
        }
        OpenCatalogApiDetailRespDTO dto = BeanUtils.toBean(api, OpenCatalogApiDetailRespDTO.class);
        dto.setGroupIds(groupIdsByApiId(Collections.singletonList(api)).getOrDefault(api.getId(), Collections.emptyList()));
        return dto;
    }

    /**
     * API 主键 → 所属服务组 ID 列表，一次批量查关联表，避免逐个 API 单查
     */
    private Map<Long, List<Long>> groupIdsByApiId(List<ApiDO> apis) {
        List<Long> apiIds = apis.stream().map(ApiDO::getId).collect(Collectors.toList());
        return apiServiceGroupRepository.listByApiIds(apiIds).stream()
                .collect(Collectors.groupingBy(ApiServiceGroupDO::getApiId,
                        Collectors.mapping(ApiServiceGroupDO::getGroupId, Collectors.toList())));
    }

}
