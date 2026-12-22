package com.deepway.adc.system.service.open;

import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.system.controller.open.vo.api.ApiPageReqVO;
import com.deepway.adc.system.controller.open.vo.api.ApiRespVO;
import com.deepway.adc.system.controller.open.vo.api.ApiSaveReqVO;

/**
 * 开放平台 API 定义管理服务：API 的创建、修改、查询与发布状态流转。
 *
 * <p>公开门户的目录查询不在本服务内，见 {@link OpenQueryService}。</p>
 */
public interface ApiService {

    /**
     * 创建 API，初始为草稿状态
     */
    Long createApi(ApiSaveReqVO reqVO);

    /**
     * 修改 API。业务标识不可变更，已发布 API 的修改会立即失效相关鉴权缓存
     */
    void updateApi(ApiSaveReqVO reqVO);

    /**
     * API 详情
     */
    ApiRespVO getApi(Long id);

    /**
     * API 分页
     */
    PageResult<ApiRespVO> pageApis(ApiPageReqVO reqVO);

    /**
     * 发布 API，发布前校验转发目标完整性
     */
    void publishApi(Long id);

    /**
     * 下架 API。下架与草稿是不同状态，表示发布过又撤回，便于审计追溯
     */
    void unpublishApi(Long id);

}
