package com.deepway.adc.system.service.open;

import cn.hutool.core.util.IdUtil;
import cn.hutool.core.util.StrUtil;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.common.util.object.BeanUtils;
import com.deepway.adc.system.controller.open.vo.app.AppPageReqVO;
import com.deepway.adc.system.controller.open.vo.app.AppRespVO;
import com.deepway.adc.system.controller.open.vo.app.AppSaveReqVO;
import com.deepway.adc.system.controller.open.vo.app.AppSecretRespVO;
import com.deepway.adc.system.controller.open.vo.app.AppStatusReqVO;
import com.deepway.adc.system.dal.dataobject.open.AppDO;
import com.deepway.adc.system.enums.open.EnabledStatusEnum;
import com.deepway.adc.system.repository.open.AppRepository;
import com.deepway.adc.system.repository.open.query.AppPageQuery;
import com.deepway.adc.system.service.open.support.OpenAuthCacheEvictor;
import com.deepway.adc.system.service.open.support.OpenCodeGenerator;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.validation.annotation.Validated;

import java.util.Objects;

import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;
import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.invalidParamException;
import static com.deepway.adc.system.enums.ErrorCodeConstants.OPEN_APP_ALREADY_DISABLED;
import static com.deepway.adc.system.enums.ErrorCodeConstants.OPEN_APP_ALREADY_ENABLED;
import static com.deepway.adc.system.enums.ErrorCodeConstants.OPEN_APP_CODE_DUPLICATE;
import static com.deepway.adc.system.enums.ErrorCodeConstants.OPEN_APP_NOT_EXISTS;

/**
 * 开放平台应用管理服务实现
 */
@Slf4j
@Service
@Validated
public class AppServiceImpl implements AppService {

    /** 密钥脱敏前缀，完整值只在创建与重置时返回一次。 */
    private static final String SECRET_MASK = "****";
    /** 脱敏后保留的密钥后缀位数。 */
    private static final int SECRET_SUFFIX_LENGTH = 4;
    private static final int CODE_GENERATION_MAX_ATTEMPTS = 5;

    @Resource
    private AppRepository appRepository;
    @Resource
    private OpenAuthCacheEvictor openAuthCacheEvictor;

    @Override
    public AppSecretRespVO createApp(AppSaveReqVO reqVO) {
        for (int attempt = 0; attempt < CODE_GENERATION_MAX_ATTEMPTS; attempt++) {
            AppDO app = new AppDO();
            app.setAppCode(OpenCodeGenerator.nextAppCode());
            app.setAppName(reqVO.getAppName());
            app.setDescription(reqVO.getDescription());
            app.setAppKey(IdUtil.fastSimpleUUID());
            app.setAppSecret(IdUtil.fastSimpleUUID());
            app.setEnabledStatus(EnabledStatusEnum.ENABLED.getValue());
            if (appRepository.existsByAppCode(app.getAppCode())) {
                continue;
            }
            try {
                appRepository.insert(app);
                log.info("[createApp] 应用创建成功, appCode={}, appKey={}", app.getAppCode(), app.getAppKey());
                return buildSecretResp(app.getAppCode(), app.getAppKey(), app.getAppSecret());
            } catch (DuplicateKeyException ex) {
                // 数据库唯一约束兜底处理多实例并发下的极低概率编码碰撞。
                if (!appRepository.existsByAppCode(app.getAppCode())) {
                    throw ex;
                }
            }
        }
        throw exception(OPEN_APP_CODE_DUPLICATE);
    }

    @Override
    public void updateApp(AppSaveReqVO reqVO) {
        AppDO app = validateAppById(reqVO.getId());
        // appCode 与凭证均不可经此接口变更，仅允许修改名称与描述
        AppDO update = new AppDO();
        update.setId(app.getId());
        update.setAppName(reqVO.getAppName());
        update.setDescription(reqVO.getDescription());
        appRepository.updateById(update);
    }

    @Override
    public AppRespVO getApp(Long id) {
        AppDO app = validateAppById(id);
        app.setAppSecret(maskSecret(app.getAppSecret()));
        return BeanUtils.toBean(app, AppRespVO.class);
    }

    @Override
    public PageResult<AppRespVO> pageApps(AppPageReqVO reqVO) {
        PageResult<AppDO> page = appRepository.page(BeanUtils.toBean(reqVO, AppPageQuery.class));
        page.getList().forEach(app -> app.setAppSecret(maskSecret(app.getAppSecret())));
        return BeanUtils.toBean(page, AppRespVO.class);
    }

    @Override
    public AppSecretRespVO resetSecret(Long id) {
        AppDO app = validateAppById(id);
        String newSecret = IdUtil.fastSimpleUUID();
        AppDO update = new AppDO();
        update.setId(app.getId());
        update.setAppSecret(newSecret);
        appRepository.updateById(update);
        // appKey 全程不变，因此只需按 appKey 删除凭证缓存
        openAuthCacheEvictor.evictCredentialByAppKey(app.getAppKey());
        log.info("[resetSecret] 密钥重置成功, appCode={}", app.getAppCode());
        return buildSecretResp(app.getAppCode(), app.getAppKey(), newSecret);
    }

    @Override
    public void updateStatus(AppStatusReqVO reqVO) {
        EnabledStatusEnum targetStatus = EnabledStatusEnum.parse(reqVO.getEnabledStatus());
        if (targetStatus == null) {
            throw invalidParamException("启用状态非法");
        }
        AppDO app = validateAppById(reqVO.getId());
        if (Objects.equals(app.getEnabledStatus(), targetStatus.getValue())) {
            throw exception(targetStatus == EnabledStatusEnum.ENABLED
                    ? OPEN_APP_ALREADY_ENABLED : OPEN_APP_ALREADY_DISABLED);
        }
        AppDO update = new AppDO();
        update.setId(app.getId());
        update.setEnabledStatus(targetStatus.getValue());
        appRepository.updateById(update);
        // 禁用后 adc-open 必须立即拒绝该应用的签名请求，不能等凭证缓存兜底过期
        openAuthCacheEvictor.evictCredentialByAppKey(app.getAppKey());
        log.info("[updateStatus] 应用状态变更, appCode={}, enabledStatus={}",
                app.getAppCode(), targetStatus.getDescription());
    }

    private AppDO validateAppById(Long id) {
        AppDO app = appRepository.getById(id);
        if (app == null) {
            throw exception(OPEN_APP_NOT_EXISTS);
        }
        return app;
    }

    private static AppSecretRespVO buildSecretResp(String appCode, String appKey, String appSecret) {
        AppSecretRespVO respVO = new AppSecretRespVO();
        respVO.setAppCode(appCode);
        respVO.setAppKey(appKey);
        respVO.setAppSecret(appSecret);
        return respVO;
    }

    /**
     * 密钥脱敏：仅保留后 4 位，完整值只在创建/重置时返回一次
     */
    private static String maskSecret(String secret) {
        if (StrUtil.isBlank(secret) || secret.length() <= SECRET_SUFFIX_LENGTH) {
            return SECRET_MASK;
        }
        return SECRET_MASK + secret.substring(secret.length() - SECRET_SUFFIX_LENGTH);
    }

}
