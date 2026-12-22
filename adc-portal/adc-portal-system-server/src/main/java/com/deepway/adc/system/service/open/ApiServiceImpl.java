package com.deepway.adc.system.service.open;

import cn.hutool.core.util.StrUtil;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.common.util.object.BeanUtils;
import com.deepway.adc.system.controller.open.vo.api.ApiPageReqVO;
import com.deepway.adc.system.controller.open.vo.api.ApiRespVO;
import com.deepway.adc.system.controller.open.vo.api.ApiSaveReqVO;
import com.deepway.adc.system.dal.dataobject.open.ApiDO;
import com.deepway.adc.system.enums.open.ExternalVisibleEnum;
import com.deepway.adc.system.enums.open.InvokeTypeEnum;
import com.deepway.adc.system.enums.open.PublishedStatusEnum;
import com.deepway.adc.system.enums.open.TenantCheckEnum;
import com.deepway.adc.system.framework.open.config.OpenApiProperties;
import com.deepway.adc.system.repository.open.ApiRepository;
import com.deepway.adc.system.repository.open.ApiServiceGroupRepository;
import com.deepway.adc.system.repository.open.query.ApiPageQuery;
import com.deepway.adc.system.service.open.support.OpenAuthCacheEvictor;
import com.deepway.adc.system.service.open.support.OpenCodeGenerator;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.validation.annotation.Validated;

import java.util.List;
import java.util.Objects;

import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;
import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.invalidParamException;
import static com.deepway.adc.system.enums.ErrorCodeConstants.OPEN_API_ALREADY_PUBLISHED;
import static com.deepway.adc.system.enums.ErrorCodeConstants.OPEN_API_CODE_DUPLICATE;
import static com.deepway.adc.system.enums.ErrorCodeConstants.OPEN_API_NOT_EXISTS;
import static com.deepway.adc.system.enums.ErrorCodeConstants.OPEN_API_NOT_PUBLISHED;
import static com.deepway.adc.system.enums.ErrorCodeConstants.OPEN_API_PATH_METHOD_DUPLICATE;
import static com.deepway.adc.system.enums.ErrorCodeConstants.OPEN_API_SCHEMA_MISSING;

/**
 * 开放平台 API 定义管理服务实现
 */
@Slf4j
@Service
@Validated
public class ApiServiceImpl implements ApiService {

    private static final int CODE_GENERATION_MAX_ATTEMPTS = 5;

    @Resource
    private ApiRepository apiRepository;
    @Resource
    private ApiServiceGroupRepository apiServiceGroupRepository;
    @Resource
    private OpenAuthCacheEvictor openAuthCacheEvictor;
    @Resource
    private OpenApiProperties openApiProperties;

    @Override
    public Long createApi(ApiSaveReqVO reqVO) {
        validatePathMethodUnique(reqVO.getPath(), reqVO.getMethod(), null);
        validateInvokeTarget(reqVO);
        validateTenantCheck(reqVO.getTenantCheck());
        validateExternalVisible(reqVO.getExternalVisible());
        for (int attempt = 0; attempt < CODE_GENERATION_MAX_ATTEMPTS; attempt++) {
            ApiDO api = BeanUtils.toBean(reqVO, ApiDO.class);
            api.setApiCode(OpenCodeGenerator.nextApiCode());
            api.setPublishedStatus(PublishedStatusEnum.DRAFT.getValue());
            // 超时未配置时落全局默认值，保证转发时行为确定
            if (api.getTimeoutMs() == null) {
                api.setTimeoutMs(openApiProperties.getDefaultTimeoutMs());
            }
            if (api.getTenantCheck() == null) {
                api.setTenantCheck(TenantCheckEnum.NOT_REQUIRED.getValue());
            }
            // 外网展示未指定时默认展示，保证既有 API 行为不变
            if (api.getExternalVisible() == null) {
                api.setExternalVisible(ExternalVisibleEnum.VISIBLE.getValue());
            }
            if (apiRepository.getByApiCode(api.getApiCode()) != null) {
                continue;
            }
            try {
                apiRepository.insert(api);
                log.info("[createApi] API创建成功(草稿), apiCode={}, path={}, method={}",
                        api.getApiCode(), api.getPath(), api.getMethod());
                return api.getId();
            } catch (DuplicateKeyException ex) {
                if (apiRepository.getByApiCode(api.getApiCode()) == null) {
                    // 不是编码碰撞时，保留路径+方法唯一约束对应的业务错误。
                    throw exception(OPEN_API_PATH_METHOD_DUPLICATE);
                }
            }
        }
        throw exception(OPEN_API_CODE_DUPLICATE);
    }

    @Override
    public void updateApi(ApiSaveReqVO reqVO) {
        ApiDO api = validateApiById(reqVO.getId());
        // 路径+方法是对外路由的唯一依据，变更后必须校验与其他 API 的冲突
        validatePathMethodUnique(reqVO.getPath(), reqVO.getMethod(), api.getId());
        validateInvokeTarget(reqVO);
        validateTenantCheck(reqVO.getTenantCheck());
        validateExternalVisible(reqVO.getExternalVisible());
        ApiDO update = BeanUtils.toBean(reqVO, ApiDO.class);
        // apiCode 为不可变业务标识，置空防止被覆盖
        update.setApiCode(null);
        apiRepository.updateById(update);
        // 仅已发布 API 才会进入鉴权缓存，草稿修改无需失效
        if (Objects.equals(api.getPublishedStatus(), PublishedStatusEnum.PUBLISHED.getValue())) {
            evictAuthCacheByApi(api.getId());
        }
    }

    @Override
    public ApiRespVO getApi(Long id) {
        return BeanUtils.toBean(validateApiById(id), ApiRespVO.class);
    }

    @Override
    public PageResult<ApiRespVO> pageApis(ApiPageReqVO reqVO) {
        PageResult<ApiDO> page = apiRepository.page(BeanUtils.toBean(reqVO, ApiPageQuery.class));
        return BeanUtils.toBean(page, ApiRespVO.class);
    }

    @Override
    public void publishApi(Long id) {
        ApiDO api = validateApiById(id);
        if (Objects.equals(api.getPublishedStatus(), PublishedStatusEnum.PUBLISHED.getValue())) {
            throw exception(OPEN_API_ALREADY_PUBLISHED);
        }
        validateInvokeTarget(BeanUtils.toBean(api, ApiSaveReqVO.class));
        validateSchemaDefined(api);
        ApiDO update = new ApiDO();
        update.setId(id);
        update.setPublishedStatus(PublishedStatusEnum.PUBLISHED.getValue());
        apiRepository.updateById(update);
        evictAuthCacheByApi(api.getId());
        log.info("[publishApi] API发布成功, apiCode={}", api.getApiCode());
    }

    @Override
    public void unpublishApi(Long id) {
        ApiDO api = validateApiById(id);
        if (!Objects.equals(api.getPublishedStatus(), PublishedStatusEnum.PUBLISHED.getValue())) {
            throw exception(OPEN_API_NOT_PUBLISHED);
        }
        ApiDO update = new ApiDO();
        update.setId(id);
        // 下架与草稿是不同状态：下架表示发布过又撤回，便于审计追溯，且可重新发布
        update.setPublishedStatus(PublishedStatusEnum.UNPUBLISHED.getValue());
        apiRepository.updateById(update);
        evictAuthCacheByApi(api.getId());
        log.info("[unpublishApi] API下架成功, apiCode={}", api.getApiCode());
    }

    private ApiDO validateApiById(Long id) {
        ApiDO api = apiRepository.getById(id);
        if (api == null) {
            throw exception(OPEN_API_NOT_EXISTS);
        }
        return api;
    }

    /**
     * path+method 是开放路由的唯一依据，重复会导致鉴权命中歧义
     */
    private void validatePathMethodUnique(String path, String method, Long excludeId) {
        ApiDO existing = apiRepository.getByPathAndMethod(path, method);
        if (existing != null && !existing.getId().equals(excludeId)) {
            throw exception(OPEN_API_PATH_METHOD_DUPLICATE);
        }
    }

    /**
     * 发布前校验转发目标完整性，避免运行时转发才发现配置缺失。
     * 调用类型的合法取值以 InvokeTypeEnum 为唯一判据，不在 VO 上重复维护正则
     */
    private void validateInvokeTarget(ApiSaveReqVO reqVO) {
        InvokeTypeEnum invokeType = InvokeTypeEnum.parse(reqVO.getInvokeType());
        if (invokeType == null) {
            throw invalidParamException("调用类型非法");
        }
        if (invokeType == InvokeTypeEnum.HTTP && StrUtil.isBlank(reqVO.getServiceUrl())) {
            throw invalidParamException("调用类型为HTTP时，后端地址(serviceUrl)不能为空");
        }
        if (invokeType == InvokeTypeEnum.FEIGN && StrUtil.isBlank(reqVO.getServiceName())) {
            throw invalidParamException("调用类型为FEIGN时，Nacos服务名(serviceName)不能为空");
        }
    }

    /**
     * 门户文档按这两段 Schema 渲染参数表，发布时缺任何一段都会让调用方看到空文档，
     * 故只在发布动作拦截；保存不拦，允许先建草稿后补定义
     */
    private void validateSchemaDefined(ApiDO api) {
        if (StrUtil.isBlank(api.getRequestSchema()) || StrUtil.isBlank(api.getResponseSchema())) {
            throw exception(OPEN_API_SCHEMA_MISSING);
        }
    }

    /**
     * 租户校验的合法取值由 TenantCheckEnum 定义，不传时由创建流程落默认值
     */
    private void validateTenantCheck(Integer tenantCheck) {
        if (tenantCheck != null && TenantCheckEnum.parse(tenantCheck) == null) {
            throw invalidParamException("租户校验取值非法");
        }
    }

    /**
     * 外网展示的合法取值由 ExternalVisibleEnum 定义，不传时由创建流程落默认值（展示）
     */
    private void validateExternalVisible(Integer externalVisible) {
        if (externalVisible != null && ExternalVisibleEnum.parse(externalVisible) == null) {
            throw invalidParamException("外网是否展示取值非法");
        }
    }

    /**
     * 失效该 API 所属服务组授权应用的鉴权缓存
     */
    private void evictAuthCacheByApi(Long apiId) {
        List<Long> groupIds = apiServiceGroupRepository.listGroupIdsByApiId(apiId);
        openAuthCacheEvictor.evictByGroupIds(groupIds);
    }

}
