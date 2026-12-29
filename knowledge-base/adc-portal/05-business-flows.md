# 05 — 核心业务流（adc-portal）

> 路径约定见 [AGENT.md](AGENT.md)。每条流给出：入口 → 逐步调用链（方法级）→ 事务边界 → 数据去向。
> 行号为勘探快照，定位以类名/方法名为准。框架类标注「框架 jar」。

## 流 1：账号密码登录 + Token 签发

### 时序图

```mermaid
sequenceDiagram
    participant FE as 前端
    participant AC as AuthController
    participant AS as AdminAuthServiceImpl
    participant CAP as CaptchaService(aj-captcha)
    participant US as AdminUserService
    participant LL as LoginLogService
    participant TS as OAuth2TokenServiceImpl
    participant CS as OAuth2ClientService
    participant PG as PG
    participant RD as Redis
    FE->>AC: POST /admin-api/system/auth/login
    AC->>AS: login(reqVO) @DataPermission(false)
    AS->>CAP: validateCaptcha (adc.captcha.enable)
    AS->>US: authenticate: getUserByUsername + isPasswordMatch(BCrypt)
    AS->>LL: createLoginLog(SUCCESS) + updateUserLogin
    AS->>TS: createAccessToken(userId, ADMIN, "default", null) @Transactional
    TS->>CS: validOAuthClientFromCache("default")
    TS->>PG: insert system_oauth2_refresh_token (UUID)
    TS->>PG: insert system_oauth2_access_token (UUID, userInfo{nickname,deptId})
    TS->>RD: set oauth2_access_token:{token} TTL=剩余秒数
    TS-->>FE: AuthLoginRespVO{accessToken,refreshToken,expiresTime}
```

### 逐步调用链

1. `AuthController.login`(L66，@PermitAll) → `AdminAuthServiceImpl.login`(L123，`@DataPermission(enable=false)`，`J/service/auth/AdminAuthServiceImpl.java`)。
2. **validateCaptcha**(L316) → doValidateCaptcha(L326)：`captchaEnable`（`@Value("${adc.captcha.enable:true}")` L96）为 false 直接 success；否则 `captchaService.verification`（aj-captcha blockPuzzle）。失败 → createLoginLog(CAPTCHA_CODE_ERROR) + 抛 AUTH_LOGIN_CAPTCHA_CODE_ERROR。
3. **authenticate**(L101)：userService.getUserByUsername → 不存在记 BAD_CREDENTIALS 日志抛 AUTH_LOGIN_BAD_CREDENTIALS；`isPasswordMatch`（BCrypt）不匹配同上；status 禁用记 USER_DISABLED 抛 AUTH_LOGIN_USER_DISABLED。
4. 若 reqVO.socialType 非空 → socialUserService.bindSocialUser（登录同时绑定社交，见流 4）。
5. **createTokenAfterLoginSuccess**(L337)：
   - createLoginLog(L172，SUCCESS)：loginLogService.createLoginLog（traceId=TracerUtils.getTraceId）+ userService.updateUserLogin(userId, clientIP)（更新 loginIp/loginDate）。
   - `oauth2TokenService.createAccessToken(userId, ADMIN, OAuth2ClientConstants.CLIENT_ID_DEFAULT="default", null)`。
6. **createAccessToken**(L63，`@Transactional(rollbackFor=Exception)`，`J/service/oauth2/OAuth2TokenServiceImpl.java`)：
   - validOAuthClientFromCache("default")（oauth_client 缓存）。
   - createOAuth2RefreshToken(L199)：UUID refreshToken，expiresTime=now+refreshTokenValiditySeconds，PG insert。
   - createOAuth2AccessToken(L179)：UUID accessToken，userInfo=buildUserInfo(L223，查 AdminUserDO 取 nickname/deptId)，expiresTime=now+accessTokenValiditySeconds，**tenantId 优先取 refreshToken.tenantId**(L188)，PG insert + `oauth2AccessTokenRedisDAO.set`(L195)。
7. RedisDAO.set(L35，`J/dal/redis/oauth2/OAuth2AccessTokenRedisDAO.java`)：清理 creator/updater/createTime/updateTime/deleted，TTL=`between(now, expiresTime, SECONDS)`，key=`oauth2_access_token:{token}`。

**事务边界**：createAccessToken 单事务（refresh+access 两 insert 原子）；登录日志/更新登录时间在事务外（createTokenAfterLoginSuccess 先写日志再调事务方法）。login 方法本身无 @Transactional。
**数据去向**：PG system_login_log、system_users(loginIp/loginDate)、system_oauth2_refresh_token、system_oauth2_access_token；Redis oauth2_access_token:{token}。
**其他登录入口**：smsLogin(L158，useSmsCode→getUserByMobile)、register(L394)、socialLogin(L192，流 4)；refreshToken(L348)→refreshAccessToken(L73，`@Transactional(noRollbackFor=ServiceException)`，删旧 access 双删 L89-90 再发新)；logout(L354)→removeAccessToken(L144，双删 access+refresh)。

## 流 2：OAuth2 授权码 SSO + 跨服务 Token 校验

### 时序图

```mermaid
sequenceDiagram
    participant FE as 前端 sso.vue
    participant OC as OAuth2OpenController
    participant GS as OAuth2GrantServiceImpl
    participant AS as OAuth2ApproveServiceImpl
    participant CODE as OAuth2CodeServiceImpl
    participant TS as OAuth2TokenServiceImpl
    participant BIZ as 业务服务(mining等)
    participant TF as TokenAuthenticationFilter(框架jar)
    participant TI as OAuth2TokenApiImpl
    FE->>OC: GET /authorize?clientId (取授权信息)
    FE->>OC: POST /authorize (approveOrDeny)
    OC->>AS: checkForPreApproval / updateAfterApproval
    OC->>GS: grantAuthorizationCodeForCode
    GS->>CODE: createAuthorizationCode → PG system_oauth2_code
    OC-->>FE: 重定向URL?code&state
    FE->>OC: POST /token (Basic client, grant_type=authorization_code)
    OC->>GS: grantAuthorizationCodeForAccessToken
    GS->>CODE: consumeAuthorizationCode (校验clientId/redirectUri/state)
    GS->>TS: createAccessToken → PG+Redis 双写
    OC-->>FE: accessToken
    BIZ->>TF: 请求带 Bearer token
    TF->>TI: Feign GET /rpc-api/system/oauth2/token/check
    TI->>TS: checkAccessToken → getAccessToken(Redis→PG→refresh兜底)
    TS-->>TF: OAuth2AccessTokenDO → LoginUser
```

### 逐步调用链

**授权阶段**（`J/controller/admin/oauth2/OAuth2OpenController.java`）：
1. GET /authorize(L182)：validOAuthClientFromCache(clientId) + oauth2ApproveService.getApproveList（用户历史授权）→ 返回 client+approves。
2. POST /authorize(L206，approveOrDeny)：
   - getGrantTypeEnum(responseType)：code→AUTHORIZATION_CODE，token→IMPLICIT。
   - validOAuthClientFromCache(clientId, null, grantType, scopes, redirectUri)（校验 redirectUri 域名+scope 范围）。
   - autoApprove=true → `OAuth2ApproveServiceImpl.checkForPreApproval`(L45，`@Transactional`)：历史已授权或 client.autoApproveScopes 命中 → true；否则返回 null url（前端不跳转）。
   - autoApprove=false → `updateAfterApproval`(L67，`@Transactional`)：按用户勾选更新 system_oauth2_approve；拒绝 → buildUnsuccessfulRedirect(access_denied)。
   - code 模式 → getAuthorizationCodeRedirect(L277)：`OAuth2GrantServiceImpl.grantAuthorizationCodeForCode`(L41) → `OAuth2CodeServiceImpl.createAuthorizationCode`(L36) PG insert system_oauth2_code → OAuth2Utils.buildAuthorizationCodeRedirectUri。
   - implicit 模式 → getImplicitGrantRedirect(L266)：grantImplicit(L35)→createAccessToken → buildImplicitRedirectUri（直接带 token）。

**换 token 阶段**：
3. POST /token(L84，@PermitAll)：obtainBasicAuthorization(L290，Basic client_id:client_secret) → validOAuthClientFromCache → switch grantType：
   - AUTHORIZATION_CODE → `grantAuthorizationCodeForAccessToken`(L49，`J/service/oauth2/OAuth2GrantServiceImpl.java`)：consumeAuthorizationCode(L48，`OAuth2CodeServiceImpl` 一次性消费) → 校验 clientId(L54)/redirectUri(L58)/state(L63) 三匹配 → createAccessToken。
   - PASSWORD → grantPassword(L73)：adminAuthService.authenticate → createAccessToken。
   - CLIENT_CREDENTIALS → grantClientCredentials(L88)：createAccessToken(userId=0)。
   - REFRESH_TOKEN → grantRefreshToken(L83)：refreshAccessToken。
   - IMPLICIT → 抛 BAD_REQUEST（token 接口不支持）。
4. DELETE /token(L144)：revokeToken(L94，先 getAccessToken 校验 clientId 再 removeAccessToken)。
5. POST /check-token(L162)：Basic client 认证 → checkAccessToken。

**跨服务校验阶段**（框架 jar + 本服务）：
6. 业务服务每请求 → `TokenAuthenticationFilter`（adc-spring-boot-starter-security）构造注入 `OAuth2TokenCommonApi` → Feign `GET http://adc-portal/rpc-api/system/oauth2/token/check`。
7. 本服务 `J/api/oauth2/OAuth2TokenApiImpl.java` checkAccessToken（`@TenantIgnore` L33）→ `OAuth2TokenServiceImpl.checkAccessToken`(L131) → getAccessToken(L104)：
   - Redis get(L106) 命中直接返回。
   - 未命中 → PG selectByAccessToken(L112)。
   - PG 无 → selectByRefreshToken(L117) 兜底（未过期则 convertToAccessToken L208，TenantUtils.execute 内 buildUserInfo）。
   - 命中且未过期 → 回填 Redis(L125)。
   - checkAccessToken 校验存在/过期，抛 UNAUTHORIZED。
8. 框架据 OAuth2AccessTokenDO 构建 LoginUser（userId/userType/tenantId/scopes/info）放入 SecurityContext。

**事务边界**：createAuthorizationCode/consumeAuthorizationCode 各自事务；checkForPreApproval/updateAfterApproval @Transactional；createAccessToken @Transactional；checkAccessToken 纯读无事务。
**数据去向**：PG system_oauth2_code（一次性）、system_oauth2_approve、system_oauth2_access_token/refresh_token；Redis oauth2_access_token。
**SSO 要点**：前后端分离，approveOrDeny 返回重定向 URL 交前端跳转（非 302）；code 一次性消费；多 client 间 token 不互通除非信任授权（类注释 L48-53）。

## 流 3：RBAC 权限校验 + 数据权限

### 时序图

```mermaid
sequenceDiagram
    participant FE as 前端
    participant CTRL as 业务Controller @PreAuthorize
    participant SS as SecurityFrameworkServiceImpl(@ss,框架jar)
    participant PC as PermissionCommonApi Feign
    participant PI as PermissionApiImpl(@Primary)
    participant PS as PermissionServiceImpl
    participant RD as Redis(user_role_ids/role/permission_menu_ids/menu_role_ids)
    participant DP as DeptDataPermissionRule(框架jar)
    FE->>CTRL: 请求 @ss.hasPermission('system:user:query')
    CTRL->>SS: hasPermission (Guava LoadingCache短缓存)
    SS->>PC: Feign hasAnyPermissions
    PC->>PI: hasAnyPermissions
    PI->>PS: hasAnyPermissions(userId, permissions)
    PS->>RD: getEnableUserRoleListByUserIdFromCache
    PS->>RD: getMenuIdListByPermissionFromCache(permission)
    PS->>RD: getMenuRoleIdListByMenuIdFromCache(menuId)
    PS->>PS: 交集判定 / super_admin兜底
    PS-->>CTRL: true/false
    CTRL->>DP: 数据权限SQL过滤(dept_id/user_id)
    DP->>PS: getDeptDataPermission(userId) @DataPermission(false)
```

### 逐步调用链

**功能权限**（`J/service/permission/PermissionServiceImpl.java`）：
1. Controller `@PreAuthorize("@ss.hasPermission('...')")` → 框架 `SecurityFrameworkServiceImpl`（Bean `ss`，Guava LoadingCache 秒级短缓存）→ `PermissionCommonApi.hasAnyPermissions` Feign → `J/api/permission/PermissionApiImpl.java`（@Primary）→ hasAnyPermissions(L63)。
2. permissions 空 → true(L65)。
3. getEnableUserRoleListByUserIdFromCache(userId)：getUserRoleIdListByUserIdFromCache(L243，`@Cacheable(user_role_ids, key=userId)`) + role 缓存 → 启用角色列表；空 → false(L71)。
4. 遍历 permission → hasAnyPermission(L93)：
   - menuService.getMenuIdListByPermissionFromCache(permission)（permission_menu_ids 缓存）；**严格模式：menuIds 空 → false**(L96)。
   - 对每个 menuId → getSelf().getMenuRoleIdListByMenuIdFromCache(L199，`@Cacheable(menu_role_ids, key=menuId)`，getSelf() 代理保证 AOP L342)。
   - menuRoleIds 与用户 roleIds 交集非空 → true(L106)。
5. 兜底：roleService.hasAnySuperAdmin(roleIds)（super_admin 全通过 L83）。
6. hasAnyRoles(L114)：用户角色 code 集合 ∩ 目标 roles。

**数据权限**（getDeptDataPermission L277，`@DataPermission(enable=false)` 防递归）：
1. 角色空 → self=true(L284)。
2. `Suppliers.memoize(() -> userService.getUser(userId).getDeptId())`(L289) 惰性求值（仅首次查 DB）。
3. 遍历角色 dataScope（DataScopeEnum）：ALL(1)→all=true；DEPT_CUSTOM(2)→dataScopeDeptIds+自己部门(L306)；DEPT_ONLY(3)→自己部门；DEPT_AND_CHILD(4)→deptService.getChildDeptIdListFromCache(deptId)+自己（deptId null 跳过 L318）；SELF(5)→self=true。
4. 框架 `DeptDataPermissionRule` 据 DeptDataPermissionRespDTO 在 SQL 拼 dept_id/user_id 过滤。规则注册 `J/framework/datapermission/config/DataPermissionConfiguration.java`：AdminUserDO.dept_id + AdminUserDO.id + DeptDO.id。

**授权变更（缓存失效）**：
- assignRoleMenu(L141，`@DSTransactional`+`@Caching` evict menu_role_ids/permission_menu_ids **allEntries**)：计算新增/删除 menuIds 差集 → insertBatch/deleteListByRoleIdAndMenuIds。
- assignUserRole(L208，`@DSTransactional`+evict user_role_ids key=userId)。
- processRoleDeleted(L170)/processMenuDeleted(L179，evict menu_role_ids key=menuId)/processUserDeleted(L232)。

**事务边界**：hasAnyPermissions/getDeptDataPermission 纯读无事务；assignRoleMenu/assignUserRole @DSTransactional（多数据源本地事务）。
**数据去向**：读 Redis 四级缓存 + PG system_user_role/system_role/system_role_menu/system_menu/system_dept；写授权时 PG 关联表 + @CacheEvict。
**缓存层级**：@ss Guava（进程内秒级）→ Redis Spring Cache（TTL 1h）→ PG。ignore-caches 含 user_role_ids/permission_menu_ids（租户豁免）。

## 流 4：IDaaS 社交登录 + 自动注册 + 绑定

### 时序图

```mermaid
sequenceDiagram
    participant FE as 前端
    participant AC as AuthController
    participant AS as AdminAuthServiceImpl
    participant SUS as SocialUserServiceImpl
    participant SCS as SocialClientService
    participant ARF as AuthRequestFactory
    participant IDR as AuthDeepwayIdaasRequest
    participant FC as IdaasFeignClient
    participant IDAAS as IDaaS用户中心
    participant US as AdminUserService
    participant PS as PermissionService
    participant PG as PG
    FE->>AC: POST /social-login {type:50, code:dw-open-token, state}
    AC->>AS: socialLogin(reqVO)
    AS->>SUS: getSocialUserByCode(ADMIN, 50, code, state)
    SUS->>SUS: authSocialUser: DB selectByTypeAndCodeAnState 复用?
    alt DB未命中
        SUS->>SCS: getAuthUser → ARF.getDefaultRequest(idaas特判)
        SCS->>IDR: login(code,state)
        IDR->>IDR: getAccessToken: code即token
        IDR->>FC: getUser(Appcode,Authorization,Poolcode)
        FC->>IDAAS: GET /idaasweb/user/getOne
        IDAAS-->>IDR: code=="00000" → uuid=userId, username=邮箱前缀
        IDR-->>SUS: AuthUser
        SUS->>PG: saveOrUpdateSocialUser @Idempotent(15s) insert/update system_social_user
    end
    SUS-->>AS: SocialUserRespDTO(userId可能null)
    alt userId==null 且 IDAAS
        AS->>US: getUserByUsername(邮箱前缀) 匹配?
        alt 未匹配
            AS->>AS: registerSocialUser: 昵称转拼音账号, 密码=账号
            AS->>US: createUser
            AS->>PS: assignUserRole(默认角色 adc.portal.biz.*)
        end
        AS->>SUS: bindSocialUser @Idempotent(60s) @Transactional 双向解绑+insert
    end
    AS->>AS: createTokenAfterLoginSuccess → 流1 token签发
```

### 逐步调用链

1. `AuthController.socialLogin`(L169，@PermitAll) → `AdminAuthServiceImpl.socialLogin`(L192)。
2. `socialUserService.getSocialUserByCode`(L138，`J/service/social/SocialUserServiceImpl.java`) → **authSocialUser**(L171)：
   - **优先 DB**：socialUserMapper.selectByTypeAndCodeAnState(socialType, code, state)(L174)——code 可用两次（社交登录未绑定时需绑定登录，code 复用），命中直接返回。
   - 未命中 → socialClientService.getAuthUser(socialType, userType, code, state)(L180) → `AuthRequestFactory.getDefaultRequest`（`J/framework/justauth/core/AuthRequestFactory.java` L165）：**IDAAS 特判**(L167) setIgnoreCheckRedirectUri(true)+setIgnoreCheckState(true) → new AuthDeepwayIdaasRequest。
   - `AuthDeepwayIdaasRequest`（`J/framework/justauth/core/AuthDeepwayIdaasRequest.java`）：getAccessToken(L40) **code 实为 dw-open-token**，直接作 accessToken；getUserInfo(L56) → `IdaasFeignClient.getUser(appCode, token, poolCode)`（`J/feign/IdaasFeignClient.java`，`@FeignClient(name="idaas-service", url="${idaas.api-url}")`，GET /idaasweb/user/getOne，头 Appcode/Authorization/Poolcode）→ 校验 code=="00000"(L75) → uuid=userId(L91)、username=邮箱前缀(L86)、nickname=nickName||name。
   - → SpringUtil.getBean(SocialUserServiceImpl).saveOrUpdateSocialUser(L182，**@Idempotent**(tenantId_socialType_authUser.uuid, 15s) L185)：selectByTypeAndOpenid → insert/update system_social_user（存 code/state/openid/token/rawTokenInfo/nickname/avatar/rawUserInfo，clean() 保证 updateTime 更新 L204）。
3. getSocialUserByCode 再 selectByUserTypeAndSocialUserId 取绑定 → SocialUserRespDTO（userId 可能 null）。
4. socialLogin：socialUser==null → 抛 AUTH_THIRD_LOGIN_NOT_BIND(L197)。
5. **userId==null 且 type==IDAAS**(L200)：
   - username=socialUser.getUserName()（邮箱前缀）；非空 → userService.getUserByUsername 匹配存量账号(L204)。
   - 匹配到 → bindSocialUser(L206)。
   - 未匹配 → **registerSocialUser**(L231)：
     - generateSocialUsername(L263)：昵称转小写拼音（toPinyin L289，pinyin4j，非汉字原样保留），空回退 userName，再空回退 "deepway"；超 25 截断；不足 4 位用 openid 数字补足(L275)；账号已存在按 1/2/3 递增(L282，≤100)。
     - reqVO.password=username（**密码=账号** L236），nickname/avatar/email/mobile 取自 socialUser。
     - userService.createUser(L241)。
     - 默认角色：`PortalBizProperties`（`J/framework/biz/config/PortalBizProperties.java`，`@RefreshScope`，prefix adc.portal.biz）：tenantRoleIdsMap.get(tenantId) 优先，否则 idaasDefaultRoleIds(L245-251) → permissionService.assignUserRole(L253)。
   - bindSocialUser(L215)。
6. **bindSocialUser**(L80，`@Idempotent`(tenantId_userType_userId_socialType, 60s) L71 + `@Transactional(rollbackFor)`)：
   - authSocialUser 取 socialUser（DB 复用）。
   - **双向解绑**：deleteByUserTypeAndSocialUserId(L87，社交用户曾绑别的用户) + deleteByUserTypeAndUserIdAndSocialType(L90，用户曾绑该类型)。
   - insert system_social_user_bind（userId/userType/socialUserId/socialType）→ 返回 openid。
7. createTokenAfterLoginSuccess（流 1 步骤 5-7）签发 token。

**事务边界**：bindSocialUser @Transactional（双向解绑+insert 原子）+ @Idempotent 60s；saveOrUpdateSocialUser @Idempotent 15s（无 @Transactional，单 insert/update）；registerSocialUser 无事务注解（createUser 内部事务 + assignUserRole @DSTransactional 各自独立）；socialLogin 整体无事务。
**数据去向**：PG system_social_user（三方身份）、system_social_user_bind（绑定）、system_users（自动注册）、system_user_role（默认角色）；出站 IDaaS /idaasweb/user/getOne。
**跨项目契约**：system_social_user* 归属本服务，mining 直连 PG 读两表取钉钉 openid（DINGTALK=20）；IDaaS=50 为公司定制，非标准 OAuth2（code 即 token，ignoreCheckState/RedirectUri）。
**授权 URL**：AuthDeepwayIdaasRequest.authorize(L111) 拼 loginBaseUrl（默认 https://ihome-dev01.deepway-inc.com/open/login）?appCode&poolCode&redirect&state；配置 `AuthDeepwayIdaasConfig`（prefix justauth.type.idaas）。

## 流 5：租户创建 + 套餐权限

### 时序图

```mermaid
sequenceDiagram
    participant FE as 前端
    participant TC as TenantController
    participant TS as TenantServiceImpl
    participant TPS as TenantPackageService
    participant TU as TenantUtils(框架jar)
    participant RS as RoleService
    participant PS as PermissionService
    participant US as AdminUserService
    participant PG as PG
    FE->>TC: POST /admin-api/system/tenant/create
    TC->>TS: createTenant @DSTransactional @DataPermission(false)
    TS->>TS: validTenantNameDuplicate + validTenantWebsiteDuplicate
    TS->>TPS: validTenantPackage(packageId)
    TS->>PG: insert system_tenant
    TS->>TU: execute(tenantId)
    TU->>RS: createRole(tenant_admin, SYSTEM)
    TU->>PS: assignRoleMenu(roleId, 套餐menuIds)
    TU->>US: createUser + assignUserRole
    TU->>PG: update system_tenant.contactUserId
    TS-->>FE: tenantId
```

### 逐步调用链（`J/service/tenant/TenantServiceImpl.java`）

1. `TenantController.create`(L78，system:tenant:create) → createTenant(L100，`@DSTransactional`+`@DataPermission(enable=false)`)。
2. validTenantNameDuplicate(L163)：selectByName，重名抛 TENANT_NAME_DUPLICATE。
3. validTenantWebsiteDuplicate(L177)：遍历 websites selectListByWebsite，重复抛 TENANT_WEBSITE_DUPLICATE。
4. tenantPackageService.validTenantPackage(packageId)：校验套餐存在/启用，返回 TenantPackageDO（menuIds）。
5. tenantMapper.insert(tenant)（L110，PG system_tenant，packageId/expireTime/accountCount/websites）。
6. **TenantUtils.execute(tenant.getId(), runnable)**(L112，框架 jar 临时切换租户上下文)：
   - createRole(L131)：RoleSaveReqVO(name=tenant_admin, code=tenant_admin, sort=0, remark="系统自动生成") → roleService.createRole(reqVO, RoleTypeEnum.SYSTEM) → **assignRoleMenu(roleId, tenantPackage.getMenuIds())**(L138，套餐全量菜单)。
   - createUser(L123)：userService.createUser(TenantConvert.convert02) → permissionService.assignUserRole(userId, singleton(roleId))。
   - tenantMapper.updateById(contactUserId=userId)(L118)。
7. 返回 tenantId。

**套餐变更**（updateTenant L144，`@DSTransactional`）：
- 校验存在/名称/域名/套餐 → updateById。
- packageId 变化 → **updateTenantRoleMenu**(L194，`@DSTransactional`)：TenantUtils.execute(tenantId) 内取所有角色（兜底校验 tenantId 匹配 L198）→ tenant_admin 角色 assignRoleMenu(套餐全量 L204)；其他角色 assignRoleMenu(自身 menuIds ∩ 套餐 L210)。

**租户校验**（validTenant L84，供框架 TenantSecurityWebFilter 经 TenantCommonApi 调用）：getTenant → null 抛 TENANT_NOT_EXISTS；status 禁用抛 TENANT_DISABLE；expireTime 过期抛 TENANT_EXPIRE。
**系统租户**：packageId=0（TenantDO.PACKAGE_ID_SYSTEM）全量菜单；validateUpdateTenant(L234) isSystemTenant 禁删/禁改（TENANT_CAN_NOT_UPDATE_SYSTEM）。
**回调**：handleTenantInfo(L283)/handleTenantMenu(L295)：isTenantDisable 则跳过，否则取当前租户执行函数式处理器（`J/service/tenant/handler/`）。

**事务边界**：createTenant/updateTenant/updateTenantRoleMenu 均 `@DSTransactional`（多数据源本地事务+数据源切换）；TenantUtils.execute 内嵌的角色/用户/授权操作在同一事务上下文。createTenant 标 @DataPermission(false) 防数据权限过滤干扰。
**数据去向**：PG system_tenant、system_role（tenant_admin）、system_role_menu（套餐菜单）、system_users（管理员）、system_user_role；assignRoleMenu/assignUserRole 触发 @CacheEvict（流 3）。
**多租户链路**：见 [02](02-architecture.md) §3（TenantContextWebFilter→TenantSecurityWebFilter→TenantDatabaseInterceptor→TenantRequestInterceptor）。

## 流 6：字典管理 + RPC 缓存

### 时序图

```mermaid
sequenceDiagram
    participant FE as 前端
    participant DC as DictDataController
    participant DS as DictDataServiceImpl
    participant RD as Redis(dict_data/dict_data_list)
    participant PG as PG system_dict_data
    participant BIZ as 业务服务
    participant DA as DictDataApiImpl(@Primary)
    FE->>DC: POST /admin-api/system/dict-data/create
    DC->>DS: createDictData @CacheEvict(dict_data_list,key=dictType)
    DS->>PG: insert
    FE->>DC: PUT /update 或 DELETE /delete
    DC->>DS: updateDictData/deleteDictData @CacheEvict(allEntries)
    DS->>PG: update/delete
    BIZ->>DA: Feign GET /rpc-api/system/dict-data/list?dictType
    DA->>DS: getDictDataListByDictType @Cacheable(dict_data_list,key=dictType,unless空)
    alt 缓存命中
        DS->>RD: get
    else 未命中
        DS->>PG: selectListByDictType
        DS->>RD: set (TTL 1h)
    end
```

### 逐步调用链（`J/service/dict/DictDataServiceImpl.java`）

**管理端 CRUD**：
1. createDictData(L70，`@CacheEvict(value=dict_data_list, key="#createReqVO.dictType")`)：validateDictTypeExists + validateDictDataValueUnique → insert。
2. updateDictData(L84，`@CacheEvict({dict_data_list, dict_data}, allEntries=true)`)：校验存在/唯一 → updateById。
3. deleteDictData(L99)/deleteDictDataList(L109)：同 allEntries 失效。
4. DictTypeController CRUD 联动（dict_type 变更影响 dict_data）。

**读缓存（两级 key）**：
- getDictData(dictType, value)(L176，`@Cacheable(value=dict_data, key="#dictType+':'+#value", unless="#result==null")`)：单条字典数据。
- getDictDataListByDictType(dictType)(L187，`@Cacheable(value=dict_data_list, key="#dictType", unless="#result==null||#result.isEmpty()")`)：类型全量列表。
- parseDictData(L181)：按 label 反查 value。
- validateDictDataList(L156)：校验值集合合法。

**RPC 读取**：
- 业务服务经 `DictDataCommonApi.list`（框架 jar）Feign → `J/api/dict/DictDataApiImpl.java`（@Primary，extends DictDataCommonApi）→ getDictDataListByDictType（走 dict_data_list 缓存）。
- 本地 `DictDataApi` 追加 GET /valid（validateDictDataList）、/get（getDictData）。

**事务边界**：CRUD 无显式 @Transactional（单条 insert/update/delete）；缓存失效经 @CacheEvict AOP（事务提交后失效）。读纯缓存/DB 无事务。
**数据去向**：PG system_dict_data/system_dict_type；Redis dict_data:{dictType}:{value}、dict_data_list:{dictType}（TTL 1h）。
**缓存约定**：unless 条件避免缓存 null/空集；update/delete 用 allEntries（一次变更涉及多 key，批量清空更快）；create 仅清对应 dictType 的 list 缓存。dict_data/dict_data_list **不在** ignore-caches（租户隔离生效）。

## 附：六流事务与数据去向速查

| 流 | 核心事务注解 | 主要 PG 表 | Redis | 出站 |
|---|---|---|---|---|
| 1 登录 | createAccessToken @Transactional | login_log/users/oauth2_refresh_token/oauth2_access_token | oauth2_access_token | — |
| 2 OAuth2 SSO | code/approve/createAccessToken 各自事务 | oauth2_code/approve/access_token/refresh_token | oauth2_access_token | 业务服务 Feign check |
| 3 RBAC | assign* @DSTransactional；读无事务 | user_role/role/role_menu/menu/dept | user_role_ids/role/permission_menu_ids/menu_role_ids | @ss Feign |
| 4 IDaaS | bindSocialUser @Transactional+@Idempotent | social_user/social_user_bind/users/user_role | 幂等键 | IdaasFeignClient |
| 5 租户 | createTenant/updateTenant @DSTransactional | tenant/role/role_menu/users/user_role | 授权缓存失效 | — |
| 6 字典 | CRUD 无事务+@CacheEvict | dict_data/dict_type | dict_data/dict_data_list | DictDataApi RPC |