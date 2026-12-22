package com.deepway.adc.system.service.open;

import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.common.util.object.BeanUtils;
import com.deepway.adc.system.controller.open.vo.api.ApiRespVO;
import com.deepway.adc.system.controller.open.vo.servicegroup.ServiceGroupApiReqVO;
import com.deepway.adc.system.controller.open.vo.servicegroup.ServiceGroupPageReqVO;
import com.deepway.adc.system.controller.open.vo.servicegroup.ServiceGroupRespVO;
import com.deepway.adc.system.controller.open.vo.servicegroup.ServiceGroupSaveReqVO;
import com.deepway.adc.system.controller.open.vo.servicegroup.ServiceGroupStatusReqVO;
import com.deepway.adc.system.dal.dataobject.open.ServiceGroupDO;
import com.deepway.adc.system.enums.open.EnabledStatusEnum;
import com.deepway.adc.system.repository.open.ApiRepository;
import com.deepway.adc.system.repository.open.ApiServiceGroupRepository;
import com.deepway.adc.system.repository.open.ServiceGroupRepository;
import com.deepway.adc.system.repository.open.query.ServiceGroupPageQuery;
import com.deepway.adc.system.service.open.support.OpenAuthCacheEvictor;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.validation.annotation.Validated;

import java.util.Collections;
import java.util.List;
import java.util.Objects;

import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;
import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.invalidParamException;
import static com.deepway.adc.system.enums.ErrorCodeConstants.OPEN_API_ALREADY_IN_GROUP;
import static com.deepway.adc.system.enums.ErrorCodeConstants.OPEN_API_NOT_EXISTS;
import static com.deepway.adc.system.enums.ErrorCodeConstants.OPEN_API_NOT_IN_GROUP;
import static com.deepway.adc.system.enums.ErrorCodeConstants.OPEN_SERVICE_GROUP_ALREADY_DISABLED;
import static com.deepway.adc.system.enums.ErrorCodeConstants.OPEN_SERVICE_GROUP_ALREADY_ENABLED;
import static com.deepway.adc.system.enums.ErrorCodeConstants.OPEN_SERVICE_GROUP_NOT_EXISTS;

/**
 * 开放平台服务组管理服务实现
 */
@Slf4j
@Service
@Validated
public class ServiceGroupServiceImpl implements ServiceGroupService {

    @Resource
    private ServiceGroupRepository serviceGroupRepository;
    @Resource
    private ApiServiceGroupRepository apiServiceGroupRepository;
    @Resource
    private ApiRepository apiRepository;
    @Resource
    private OpenAuthCacheEvictor openAuthCacheEvictor;

    @Override
    public Long createGroup(ServiceGroupSaveReqVO reqVO) {
        ServiceGroupDO group = new ServiceGroupDO();
        group.setName(reqVO.getName());
        group.setDescription(reqVO.getDescription());
        group.setEnabledStatus(EnabledStatusEnum.ENABLED.getValue());
        serviceGroupRepository.insert(group);
        log.info("[createGroup] 服务组创建成功, groupId={}", group.getId());
        return group.getId();
    }

    @Override
    public void updateGroup(ServiceGroupSaveReqVO reqVO) {
        ServiceGroupDO group = validateGroupById(reqVO.getId());
        ServiceGroupDO update = new ServiceGroupDO();
        update.setId(group.getId());
        update.setName(reqVO.getName());
        update.setDescription(reqVO.getDescription());
        serviceGroupRepository.updateById(update);
    }

    @Override
    public void updateStatus(ServiceGroupStatusReqVO reqVO) {
        EnabledStatusEnum targetStatus = EnabledStatusEnum.parse(reqVO.getEnabledStatus());
        if (targetStatus == null) {
            throw invalidParamException("启用状态非法");
        }
        ServiceGroupDO group = validateGroupById(reqVO.getId());
        if (Objects.equals(group.getEnabledStatus(), targetStatus.getValue())) {
            throw exception(targetStatus == EnabledStatusEnum.ENABLED
                    ? OPEN_SERVICE_GROUP_ALREADY_ENABLED : OPEN_SERVICE_GROUP_ALREADY_DISABLED);
        }
        ServiceGroupDO update = new ServiceGroupDO();
        update.setId(group.getId());
        update.setEnabledStatus(targetStatus.getValue());
        serviceGroupRepository.updateById(update);
        // 组禁用等同于组内 API 全部下线，必须失效授权该组的应用鉴权缓存，否则 TTL 内仍会放行
        openAuthCacheEvictor.evictByGroupIds(Collections.singletonList(group.getId()));
        log.info("[updateStatus] 服务组状态变更, groupId={}, enabledStatus={}",
                reqVO.getId(), targetStatus.getDescription());
    }

    @Override
    public ServiceGroupRespVO getGroup(Long id) {
        return BeanUtils.toBean(validateGroupById(id), ServiceGroupRespVO.class);
    }

    @Override
    public PageResult<ServiceGroupRespVO> pageGroups(ServiceGroupPageReqVO reqVO) {
        PageResult<ServiceGroupDO> page = serviceGroupRepository.page(
                BeanUtils.toBean(reqVO, ServiceGroupPageQuery.class));
        return BeanUtils.toBean(page, ServiceGroupRespVO.class);
    }

    @Override
    public void addApiToGroup(ServiceGroupApiReqVO reqVO) {
        validateGroupById(reqVO.getGroupId());
        if (apiRepository.getById(reqVO.getApiId()) == null) {
            throw exception(OPEN_API_NOT_EXISTS);
        }
        if (apiServiceGroupRepository.existsByApiIdAndGroupId(reqVO.getApiId(), reqVO.getGroupId())) {
            throw exception(OPEN_API_ALREADY_IN_GROUP);
        }
        apiServiceGroupRepository.addApiToGroup(reqVO.getApiId(), reqVO.getGroupId());
        // 组内成员变化会影响所有授权该组的应用，定向失效其鉴权缓存
        openAuthCacheEvictor.evictByGroupIds(Collections.singletonList(reqVO.getGroupId()));
        log.info("[addApiToGroup] 服务组添加API, groupId={}, apiId={}", reqVO.getGroupId(), reqVO.getApiId());
    }

    @Override
    public void removeApiFromGroup(Long groupId, Long apiId) {
        validateGroupById(groupId);
        if (!apiServiceGroupRepository.existsByApiIdAndGroupId(apiId, groupId)) {
            throw exception(OPEN_API_NOT_IN_GROUP);
        }
        apiServiceGroupRepository.removeApiFromGroup(apiId, groupId);
        openAuthCacheEvictor.evictByGroupIds(Collections.singletonList(groupId));
        log.info("[removeApiFromGroup] 服务组移除API, groupId={}, apiId={}", groupId, apiId);
    }

    @Override
    public List<ApiRespVO> listApisByGroup(Long groupId) {
        validateGroupById(groupId);
        List<Long> apiIds = apiServiceGroupRepository.listApiIdsByGroupId(groupId);
        return BeanUtils.toBean(apiRepository.listByIds(apiIds), ApiRespVO.class);
    }

    private ServiceGroupDO validateGroupById(Long id) {
        ServiceGroupDO group = serviceGroupRepository.getById(id);
        if (group == null) {
            throw exception(OPEN_SERVICE_GROUP_NOT_EXISTS);
        }
        return group;
    }

}
