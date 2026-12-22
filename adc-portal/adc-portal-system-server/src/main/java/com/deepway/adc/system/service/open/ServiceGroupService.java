package com.deepway.adc.system.service.open;

import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.system.controller.open.vo.api.ApiRespVO;
import com.deepway.adc.system.controller.open.vo.servicegroup.ServiceGroupApiReqVO;
import com.deepway.adc.system.controller.open.vo.servicegroup.ServiceGroupPageReqVO;
import com.deepway.adc.system.controller.open.vo.servicegroup.ServiceGroupRespVO;
import com.deepway.adc.system.controller.open.vo.servicegroup.ServiceGroupSaveReqVO;
import com.deepway.adc.system.controller.open.vo.servicegroup.ServiceGroupStatusReqVO;

import java.util.List;

/**
 * 开放平台服务组管理服务：服务组的创建、修改、查询、启停与组内 API 成员维护。
 *
 * <p>服务组属主数据，不允许删除，下线即置为禁用；禁用后组内 API 对所有应用立即不可调用。</p>
 */
public interface ServiceGroupService {

    /**
     * 创建服务组，初始为启用状态
     */
    Long createGroup(ServiceGroupSaveReqVO reqVO);

    /**
     * 修改服务组名称与描述
     */
    void updateGroup(ServiceGroupSaveReqVO reqVO);

    /**
     * 启用/禁用服务组，立即失效授权该组的全部应用的鉴权缓存
     */
    void updateStatus(ServiceGroupStatusReqVO reqVO);

    /**
     * 服务组详情
     */
    ServiceGroupRespVO getGroup(Long id);

    /**
     * 服务组分页
     */
    PageResult<ServiceGroupRespVO> pageGroups(ServiceGroupPageReqVO reqVO);

    /**
     * 向服务组添加 API，立即失效授权该组的全部应用的鉴权缓存
     */
    void addApiToGroup(ServiceGroupApiReqVO reqVO);

    /**
     * 从服务组移除 API，立即失效授权该组的全部应用的鉴权缓存
     */
    void removeApiFromGroup(Long groupId, Long apiId);

    /**
     * 服务组下的 API 列表
     */
    List<ApiRespVO> listApisByGroup(Long groupId);

}
