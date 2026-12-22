package com.deepway.adc.system.service.open;

import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.system.api.open.dto.OpenApiRouteRespDTO;
import com.deepway.adc.system.api.open.dto.OpenAppCredentialRespDTO;
import com.deepway.adc.system.api.open.dto.OpenCatalogApiDetailRespDTO;
import com.deepway.adc.system.api.open.dto.OpenCatalogApiPageReqDTO;
import com.deepway.adc.system.api.open.dto.OpenCatalogApiRespDTO;
import com.deepway.adc.system.api.open.dto.OpenCatalogGroupRespDTO;

import java.util.List;

/**
 * 开放平台对外查询服务，专供 RPC 调用。
 *
 * <p>与管控面 Service 的区别：出入参一律为 system-api 的 DTO，不出现 VO，DO 不出实现类。</p>
 *
 * <p>6 个方法一律不抛 {@code OPEN_*} 业务错误码，「查不到」按 null / 空集合 / false 返回。
 * 这些错误码只在 26 个管控面接口语义上成立；查询接口若抛出，adc-open 侧解包时会把 portal 的
 * 内部编号透到 {@code /open/**} 对外响应上，破坏原有错误码契约。故障与拒绝的判定留给 adc-open。</p>
 */
public interface OpenQueryService {

    /**
     * 根据 appKey 获得应用凭证（含明文密钥，仅供 adc-open 验签链路使用）
     *
     * @return 应用凭证，查不到返回 null
     */
    OpenAppCredentialRespDTO getAppCredential(String appKey);

    /**
     * 获得应用已授权且已发布的 API 路由清单
     *
     * @return 路由清单，无有效授权返回空集合
     */
    List<OpenApiRouteRespDTO> listApiRoute(Long appId);

    /**
     * 校验应用是否已获得指定租户的授权
     *
     * @return 未授权返回 false，不抛异常
     */
    Boolean isTenantAuthorized(Long appId, Long tenantId);

    /**
     * 已发布 API 的公开目录分页
     */
    PageResult<OpenCatalogApiRespDTO> pagePublishedCatalog(OpenCatalogApiPageReqDTO pageReqDTO);

    /**
     * 已发布 API 所属的服务组清单，只含启用状态且组内有已发布 API 的服务组
     */
    List<OpenCatalogGroupRespDTO> listPublishedGroups();

    /**
     * 按 apiCode 获得已发布 API 的公开详情，含入参与出参定义，供门户详情页渲染
     *
     * @return 详情，未发布或不存在返回 null
     */
    OpenCatalogApiDetailRespDTO getPublishedCatalogDetail(String apiCode);

}
