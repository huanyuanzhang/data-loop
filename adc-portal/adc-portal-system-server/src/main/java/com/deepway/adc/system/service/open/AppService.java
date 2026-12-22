package com.deepway.adc.system.service.open;

import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.system.controller.open.vo.app.AppPageReqVO;
import com.deepway.adc.system.controller.open.vo.app.AppRespVO;
import com.deepway.adc.system.controller.open.vo.app.AppSaveReqVO;
import com.deepway.adc.system.controller.open.vo.app.AppSecretRespVO;
import com.deepway.adc.system.controller.open.vo.app.AppStatusReqVO;

/**
 * 开放平台应用管理服务：应用的创建、修改、查询、密钥重置与启停。
 *
 * <p>应用属主数据，不提供删除，下线即置为禁用。授权关系见 {@link AuthorizationService}。</p>
 */
public interface AppService {

    /**
     * 创建应用。自动生成 appKey/appSecret，完整密钥仅此次返回
     */
    AppSecretRespVO createApp(AppSaveReqVO reqVO);

    /**
     * 修改应用。仅可修改名称与描述，业务标识不可变更
     */
    void updateApp(AppSaveReqVO reqVO);

    /**
     * 应用详情。密钥已脱敏，仅保留后 4 位
     */
    AppRespVO getApp(Long id);

    /**
     * 应用分页。密钥已脱敏
     */
    PageResult<AppRespVO> pageApps(AppPageReqVO reqVO);

    /**
     * 重置密钥，完整新密钥仅此次返回
     */
    AppSecretRespVO resetSecret(Long id);

    /**
     * 启用/禁用应用
     */
    void updateStatus(AppStatusReqVO reqVO);

}
