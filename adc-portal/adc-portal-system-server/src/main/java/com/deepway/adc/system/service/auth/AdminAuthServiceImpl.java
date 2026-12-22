package com.deepway.adc.system.service.auth;

import cn.hutool.core.collection.CollectionUtil;
import cn.hutool.core.util.ObjectUtil;
import cn.hutool.core.util.StrUtil;
import com.deepway.adc.framework.common.enums.CommonStatusEnum;
import com.deepway.adc.framework.common.enums.UserTypeEnum;
import com.deepway.adc.framework.common.util.monitor.TracerUtils;
import com.deepway.adc.framework.common.util.object.BeanUtils;
import com.deepway.adc.framework.common.util.servlet.ServletUtils;
import com.deepway.adc.framework.common.util.validation.ValidationUtils;
import com.deepway.adc.framework.datapermission.core.annotation.DataPermission;
import com.deepway.adc.framework.tenant.core.context.TenantContextHolder;
import com.deepway.adc.system.api.logger.dto.LoginLogCreateReqDTO;
import com.deepway.adc.system.api.sms.SmsCodeApi;
import com.deepway.adc.system.api.sms.dto.code.SmsCodeUseReqDTO;
import com.deepway.adc.system.api.social.dto.SocialUserBindReqDTO;
import com.deepway.adc.system.api.social.dto.SocialUserRespDTO;
import com.deepway.adc.system.controller.admin.auth.vo.*;
import com.deepway.adc.system.controller.admin.user.vo.user.UserSaveReqVO;
import com.deepway.adc.system.convert.auth.AuthConvert;
import com.deepway.adc.system.dal.dataobject.oauth2.OAuth2AccessTokenDO;
import com.deepway.adc.system.dal.dataobject.user.AdminUserDO;
import com.deepway.adc.system.enums.logger.LoginLogTypeEnum;
import com.deepway.adc.system.enums.logger.LoginResultEnum;
import com.deepway.adc.system.enums.oauth2.OAuth2ClientConstants;
import com.deepway.adc.system.enums.sms.SmsSceneEnum;
import com.deepway.adc.system.enums.social.SocialTypeEnum;
import com.deepway.adc.system.framework.biz.config.PortalBizProperties;
import com.deepway.adc.system.service.logger.LoginLogService;
import com.deepway.adc.system.service.member.MemberService;
import com.deepway.adc.system.service.oauth2.OAuth2TokenService;
import com.deepway.adc.system.service.permission.PermissionService;
import com.deepway.adc.system.service.social.SocialUserService;
import com.deepway.adc.system.service.user.AdminUserService;
import com.anji.captcha.model.common.ResponseModel;
import com.anji.captcha.model.vo.CaptchaVO;
import com.anji.captcha.service.CaptchaService;
import com.google.common.annotations.VisibleForTesting;
import jakarta.annotation.Resource;
import jakarta.validation.Validator;
import lombok.Setter;
import lombok.extern.slf4j.Slf4j;
import net.sourceforge.pinyin4j.PinyinHelper;
import net.sourceforge.pinyin4j.format.HanyuPinyinCaseType;
import net.sourceforge.pinyin4j.format.HanyuPinyinOutputFormat;
import net.sourceforge.pinyin4j.format.HanyuPinyinToneType;
import net.sourceforge.pinyin4j.format.HanyuPinyinVCharType;
import net.sourceforge.pinyin4j.format.exception.BadHanyuPinyinOutputFormatCombination;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;

import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;
import static com.deepway.adc.framework.common.util.servlet.ServletUtils.getClientIP;
import static com.deepway.adc.system.enums.ErrorCodeConstants.*;

/**
 * Auth Service 实现类
 *
 * @author 芋道源码
 */
@Service
@Slf4j
public class AdminAuthServiceImpl implements AdminAuthService {

    @Resource
    private AdminUserService userService;
    @Resource
    private LoginLogService loginLogService;
    @Resource
    private OAuth2TokenService oauth2TokenService;
    @Resource
    private SocialUserService socialUserService;
    @Resource
    private MemberService memberService;
    @Resource
    private Validator validator;
    @Resource
    private CaptchaService captchaService;
    @Resource
    private SmsCodeApi smsCodeApi;
    @Resource
    private PermissionService permissionService;
    @Resource
    private PortalBizProperties socialLoginBizProperties;

    /**
     * 验证码的开关，默认为 true
     */
    @Value("${adc.captcha.enable:true}")
    @Setter // 为了单测：开启或者关闭验证码
    private Boolean captchaEnable;

    @Override
    public AdminUserDO authenticate(String username, String password) {
        final LoginLogTypeEnum logTypeEnum = LoginLogTypeEnum.LOGIN_USERNAME;
        // 校验账号是否存在
        AdminUserDO user = userService.getUserByUsername(username);
        if (user == null) {
            createLoginLog(null, username, logTypeEnum, LoginResultEnum.BAD_CREDENTIALS);
            throw exception(AUTH_LOGIN_BAD_CREDENTIALS);
        }
        if (!userService.isPasswordMatch(password, user.getPassword())) {
            createLoginLog(user.getId(), username, logTypeEnum, LoginResultEnum.BAD_CREDENTIALS);
            throw exception(AUTH_LOGIN_BAD_CREDENTIALS);
        }
        // 校验是否禁用
        if (CommonStatusEnum.isDisable(user.getStatus())) {
            createLoginLog(user.getId(), username, logTypeEnum, LoginResultEnum.USER_DISABLED);
            throw exception(AUTH_LOGIN_USER_DISABLED);
        }
        return user;
    }

    @Override
    @DataPermission(enable = false)
    public AuthLoginRespVO login(AuthLoginReqVO reqVO) {
        // 校验验证码
        validateCaptcha(reqVO);

        // 使用账号密码，进行登录
        AdminUserDO user = authenticate(reqVO.getUsername(), reqVO.getPassword());

        // 如果 socialType 非空，说明需要绑定社交用户
        if (reqVO.getSocialType() != null) {
            socialUserService.bindSocialUser(new SocialUserBindReqDTO(user.getId(), getUserType().getValue(),
                    reqVO.getSocialType(), reqVO.getSocialCode(), reqVO.getSocialState()));
        }
        // 创建 Token 令牌，记录登录日志
        return createTokenAfterLoginSuccess(user.getId(), reqVO.getUsername(), LoginLogTypeEnum.LOGIN_USERNAME);
    }

    @Override
    public void sendSmsCode(AuthSmsSendReqVO reqVO) {
        // 如果是重置密码场景，需要校验图形验证码是否正确
        if (Objects.equals(SmsSceneEnum.ADMIN_MEMBER_RESET_PASSWORD.getScene(), reqVO.getScene())) {
            ResponseModel response = doValidateCaptcha(reqVO);
            if (!response.isSuccess()) {
                throw exception(AUTH_REGISTER_CAPTCHA_CODE_ERROR, response.getRepMsg());
            }
        }

        // 登录场景，验证是否存在
        if (userService.getUserByMobile(reqVO.getMobile()) == null) {
            throw exception(AUTH_MOBILE_NOT_EXISTS);
        }
        // 发送验证码
        smsCodeApi.sendSmsCode(AuthConvert.INSTANCE.convert(reqVO).setCreateIp(getClientIP()));
    }

    @Override
    public AuthLoginRespVO smsLogin(AuthSmsLoginReqVO reqVO) {
        // 校验验证码
        smsCodeApi.useSmsCode(AuthConvert.INSTANCE.convert(reqVO, SmsSceneEnum.ADMIN_MEMBER_LOGIN.getScene(), getClientIP())).checkError();

        // 获得用户信息
        AdminUserDO user = userService.getUserByMobile(reqVO.getMobile());
        if (user == null) {
            throw exception(USER_NOT_EXISTS);
        }

        // 创建 Token 令牌，记录登录日志
        return createTokenAfterLoginSuccess(user.getId(), reqVO.getMobile(), LoginLogTypeEnum.LOGIN_MOBILE);
    }

    private void createLoginLog(Long userId, String username,
                                LoginLogTypeEnum logTypeEnum, LoginResultEnum loginResult) {
        // 插入登录日志
        LoginLogCreateReqDTO reqDTO = new LoginLogCreateReqDTO();
        reqDTO.setLogType(logTypeEnum.getType());
        reqDTO.setTraceId(TracerUtils.getTraceId());
        reqDTO.setUserId(userId);
        reqDTO.setUserType(getUserType().getValue());
        reqDTO.setUsername(username);
        reqDTO.setUserAgent(ServletUtils.getUserAgent());
        reqDTO.setUserIp(ServletUtils.getClientIP());
        reqDTO.setResult(loginResult.getResult());
        loginLogService.createLoginLog(reqDTO);
        // 更新最后登录时间
        if (userId != null && Objects.equals(LoginResultEnum.SUCCESS.getResult(), loginResult.getResult())) {
            userService.updateUserLogin(userId, ServletUtils.getClientIP());
        }
    }

    @Override
    public AuthLoginRespVO socialLogin(AuthSocialLoginReqVO reqVO) {
        // 使用 code 授权码，进行登录。然后，获得到绑定的用户编号
        SocialUserRespDTO socialUser = socialUserService.getSocialUserByCode(UserTypeEnum.ADMIN.getValue(), reqVO.getType(),
                reqVO.getCode(), reqVO.getState());
        if (socialUser == null) {
            throw exception(AUTH_THIRD_LOGIN_NOT_BIND);
        }
        //暂时仅支持IDASS用户中心后台自动注册用户绑定
        if (socialUser.getUserId() == null && SocialTypeEnum.IDAAS.getType().equals(reqVO.getType())) {
            AdminUserDO user;
            String username = socialUser.getUserName();
            // IDDS 无邮箱且无账号名的用户没有可匹配的 username，直接走自动注册
            user = StrUtil.isBlank(username) ? null : userService.getUserByUsername(username);
            if (user != null) {
                socialUserService.bindSocialUser(new SocialUserBindReqDTO(
                        user.getId(), UserTypeEnum.ADMIN.getValue(), reqVO.getType(),
                        reqVO.getCode(), reqVO.getState()));
            } else {
                Long userId = registerSocialUser(socialUser);
                user = userService.getUser(userId);
                if (user == null) {
                    throw exception(USER_NOT_EXISTS);
                }
                socialUserService.bindSocialUser(new SocialUserBindReqDTO(
                        user.getId(), UserTypeEnum.ADMIN.getValue(), reqVO.getType(),
                        reqVO.getCode(), reqVO.getState()));
            }
            socialUser.setUserId(user.getId());
        }
        // 获得用户
        AdminUserDO user = userService.getUser(socialUser.getUserId());
        if (user == null) {
            throw exception(USER_NOT_EXISTS);
        }

        // 创建 Token 令牌，记录登录日志
        return createTokenAfterLoginSuccess(user.getId(), user.getUsername(), LoginLogTypeEnum.LOGIN_SOCIAL);
    }

    public Long registerSocialUser(SocialUserRespDTO socialUser) {
        UserSaveReqVO reqVO = new UserSaveReqVO();
        String username = generateSocialUsername(socialUser);
        reqVO.setUsername(username);
        //后台自动注册用户时账号密码都设置为账号
        reqVO.setPassword(username);
        reqVO.setNickname(socialUser.getNickname());
        reqVO.setAvatar(socialUser.getAvatar());
        reqVO.setEmail(socialUser.getEmail());
        reqVO.setMobile(socialUser.getMobile());
        Long userId = userService.createUser(reqVO);
        // 绑定默认角色   不同租户下用户注册使用的默认角色不同
        List<Long> defaultRoleIds = new ArrayList<>();
        Long tenantId = TenantContextHolder.getTenantId();
        if (CollectionUtil.isNotEmpty(socialLoginBizProperties.getTenantRoleIdsMap())
                && ObjectUtil.isNotEmpty(tenantId)
                && CollectionUtil.isNotEmpty(socialLoginBizProperties.getTenantRoleIdsMap().get(tenantId))) {
            defaultRoleIds = socialLoginBizProperties.getTenantRoleIdsMap().get(tenantId);
        } else {
            defaultRoleIds = socialLoginBizProperties.getIdaasDefaultRoleIds();
        }
        if (defaultRoleIds != null && !defaultRoleIds.isEmpty()) {
            permissionService.assignUserRole(userId, new HashSet<>(defaultRoleIds));
        }
        return userId;
    }

    /**
     * 生成 IDaaS 自动注册的用户账号：昵称转小写拼音（非汉字字符原样保留），
     * 账号已存在时按 1、2、3 递增；无昵称可用时回退 IDDS userName（邮箱前缀）。
     * 用户账号校验规则为 4-30 位字母数字（UserSaveReqVO）。
     */
    private String generateSocialUsername(SocialUserRespDTO socialUser) {
        String source = StrUtil.isNotBlank(socialUser.getNickname()) ? socialUser.getNickname() : socialUser.getUserName();
        String base = toPinyin(source);
        if (StrUtil.isBlank(base)) {
            base = "deepway";
        }
        // 预留递增后缀空间，超长截断
        if (base.length() > 25) {
            base = base.substring(0, 25);
        }
        // 长度不足 4 位时用 IDDS userId 的数字补足
        String openid = socialUser.getOpenid();
        while (base.length() < 4 && StrUtil.isNotBlank(openid) && openid.replaceAll("\\D", "").length() > 0) {
            String digits = openid.replaceAll("\\D", "");
            base = base + digits.charAt(0);
            openid = digits.substring(1);
        }
        String username = base;
        int suffix = 1;
        while (suffix <= 100 && userService.getUserByUsername(username) != null) {
            username = base + suffix;
            suffix++;
        }
        return username;
    }

    private String toPinyin(String text) {
        if (StrUtil.isBlank(text)) {
            return "";
        }
        HanyuPinyinOutputFormat format = new HanyuPinyinOutputFormat();
        format.setCaseType(HanyuPinyinCaseType.LOWERCASE);
        format.setToneType(HanyuPinyinToneType.WITHOUT_TONE);
        format.setVCharType(HanyuPinyinVCharType.WITH_V);
        StringBuilder sb = new StringBuilder();
        for (char c : text.toCharArray()) {
            if (c >= 0x4E00 && c <= 0x9FA5) {
                try {
                    String[] items = PinyinHelper.toHanyuPinyinStringArray(c, format);
                    if (items != null && items.length > 0) {
                        sb.append(items[0]);
                    }
                } catch (BadHanyuPinyinOutputFormatCombination e) {
                    // 单个汉字转拼音失败时跳过该字符
                }
            } else if (Character.isLetterOrDigit(c)) {
                sb.append(c);
            }
        }
        return sb.toString();
    }

    @VisibleForTesting
    void validateCaptcha(AuthLoginReqVO reqVO) {
        ResponseModel response = doValidateCaptcha(reqVO);
        // 校验验证码
        if (!response.isSuccess()) {
            // 创建登录失败日志（验证码不正确)
            createLoginLog(null, reqVO.getUsername(), LoginLogTypeEnum.LOGIN_USERNAME, LoginResultEnum.CAPTCHA_CODE_ERROR);
            throw exception(AUTH_LOGIN_CAPTCHA_CODE_ERROR, response.getRepMsg());
        }
    }

    private ResponseModel doValidateCaptcha(CaptchaVerificationReqVO reqVO) {
        // 如果验证码关闭，则不进行校验
        if (!captchaEnable) {
            return ResponseModel.success();
        }
        ValidationUtils.validate(validator, reqVO, CaptchaVerificationReqVO.CodeEnableGroup.class);
        CaptchaVO captchaVO = new CaptchaVO();
        captchaVO.setCaptchaVerification(reqVO.getCaptchaVerification());
        return captchaService.verification(captchaVO);
    }

    private AuthLoginRespVO createTokenAfterLoginSuccess(Long userId, String username, LoginLogTypeEnum logType) {
        // 插入登陆日志
        createLoginLog(userId, username, logType, LoginResultEnum.SUCCESS);
        // 创建访问令牌
        OAuth2AccessTokenDO accessTokenDO = oauth2TokenService.createAccessToken(userId, getUserType().getValue(),
                OAuth2ClientConstants.CLIENT_ID_DEFAULT, null);
        // 构建返回结果
        return BeanUtils.toBean(accessTokenDO, AuthLoginRespVO.class);
    }

    @Override
    public AuthLoginRespVO refreshToken(String refreshToken) {
        OAuth2AccessTokenDO accessTokenDO = oauth2TokenService.refreshAccessToken(refreshToken, OAuth2ClientConstants.CLIENT_ID_DEFAULT);
        return BeanUtils.toBean(accessTokenDO, AuthLoginRespVO.class);
    }

    @Override
    public void logout(String token, Integer logType) {
        // 删除访问令牌
        OAuth2AccessTokenDO accessTokenDO = oauth2TokenService.removeAccessToken(token);
        if (accessTokenDO == null) {
            return;
        }
        // 删除成功，则记录登出日志
        createLogoutLog(accessTokenDO.getUserId(), accessTokenDO.getUserType(), logType);
    }

    private void createLogoutLog(Long userId, Integer userType, Integer logType) {
        LoginLogCreateReqDTO reqDTO = new LoginLogCreateReqDTO();
        reqDTO.setLogType(logType);
        reqDTO.setTraceId(TracerUtils.getTraceId());
        reqDTO.setUserId(userId);
        reqDTO.setUserType(userType);
        if (ObjectUtil.equal(getUserType().getValue(), userType)) {
            reqDTO.setUsername(getUsername(userId));
        } else {
            reqDTO.setUsername(memberService.getMemberUserMobile(userId));
        }
        reqDTO.setUserAgent(ServletUtils.getUserAgent());
        reqDTO.setUserIp(ServletUtils.getClientIP());
        reqDTO.setResult(LoginResultEnum.SUCCESS.getResult());
        loginLogService.createLoginLog(reqDTO);
    }

    private String getUsername(Long userId) {
        if (userId == null) {
            return null;
        }
        AdminUserDO user = userService.getUser(userId);
        return user != null ? user.getUsername() : null;
    }

    private UserTypeEnum getUserType() {
        return UserTypeEnum.ADMIN;
    }

    @Override
    public AuthLoginRespVO register(AuthRegisterReqVO registerReqVO) {
        // 1. 校验验证码
        validateCaptcha(registerReqVO);

        // 2. 校验用户名是否已存在
        Long userId = userService.registerUser(registerReqVO);

        // 3. 创建 Token 令牌，记录登录日志
        return createTokenAfterLoginSuccess(userId, registerReqVO.getUsername(), LoginLogTypeEnum.LOGIN_USERNAME);
    }

    @VisibleForTesting
    void validateCaptcha(AuthRegisterReqVO reqVO) {
        ResponseModel response = doValidateCaptcha(reqVO);
        // 验证不通过
        if (!response.isSuccess()) {
            throw exception(AUTH_REGISTER_CAPTCHA_CODE_ERROR, response.getRepMsg());
        }
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void resetPassword(AuthResetPasswordReqVO reqVO) {
        AdminUserDO userByMobile = userService.getUserByMobile(reqVO.getMobile());
        if (userByMobile == null) {
            throw exception(USER_MOBILE_NOT_EXISTS);
        }

        smsCodeApi.useSmsCode(new SmsCodeUseReqDTO()
                .setCode(reqVO.getCode())
                .setMobile(reqVO.getMobile())
                .setScene(SmsSceneEnum.ADMIN_MEMBER_RESET_PASSWORD.getScene())
                .setUsedIp(getClientIP())
        ).checkError();

        userService.updateUserPassword(userByMobile.getId(), reqVO.getPassword());
    }
}
