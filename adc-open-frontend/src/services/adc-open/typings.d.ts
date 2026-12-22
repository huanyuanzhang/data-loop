declare namespace API {
  type ApiPageReqVO = {
    /** 页码，从 1 开始 */
    pageNo: number;
    /** 每页条数，最大值为 200 */
    pageSize: number;
    /** API 名称，模糊匹配 */
    name?: string;
    /** 请求路径，模糊匹配 */
    path?: string;
    /** HTTP 方法 */
    method?: string;
    /** 调用类型：HTTP/FEIGN */
    invokeType?: string;
    /** 发布状态：1=草稿，2=已发布，3=已下架 */
    publishedStatus?: number;
  };

  type ApiRespVO = {
    /** 主键 */
    id?: number;
    /** 业务唯一标识 */
    apiCode?: string;
    /** API 名称 */
    name?: string;
    /** 请求路径 */
    path?: string;
    /** HTTP 方法 */
    method?: string;
    /** 调用类型：HTTP=直连后端地址，FEIGN=Nacos服务发现 */
    invokeType?: string;
    /** Nacos 服务名，invoke_type=FEIGN 时使用 */
    serviceName?: string;
    /** HTTP 后端地址，invoke_type=HTTP 时使用 */
    serviceUrl?: string;
    /** 超时毫秒数 */
    timeoutMs?: number;
    /** 发布状态：1=草稿，2=已发布，3=已下架 */
    publishedStatus?: number;
    /** 租户校验：1=需要租户，2=无需租户 */
    tenantCheck?: number;
    /** 描述 */
    description?: string;
    /** 入参定义，JSON Schema 文本 */
    requestSchema?: string;
    /** 出参定义，JSON Schema 文本，只描述响应体 data 字段 */
    responseSchema?: string;
    /** 创建人 */
    creator?: string;
    /** 创建时间 */
    createTime?: string;
    /** 更新人 */
    updater?: string;
    /** 更新时间 */
    updateTime?: string;
  };

  type ApiSaveReqVO = {
    /** 主键，修改时必填 */
    id?: number;
    /** 业务唯一标识，创建时必填，修改时不可变更 */
    apiCode: string;
    /** API 名称 */
    name: string;
    /** 请求路径，不含 /open 前缀 */
    path: string;
    /** HTTP 方法 */
    method: string;
    /** 调用类型：HTTP=直连后端地址，FEIGN=Nacos服务发现 */
    invokeType: string;
    /** Nacos 服务名，invoke_type=FEIGN 时必填 */
    serviceName?: string;
    /** HTTP 后端地址，仅 host:port，invoke_type=HTTP 时必填 */
    serviceUrl?: string;
    /** 超时毫秒数 */
    timeoutMs?: number;
    /** 租户校验：1=需要租户，2=无需租户；不传默认无需租户 */
    tenantCheck?: number;
    /** 描述 */
    description?: string;
    /** 入参定义，JSON Schema 文本；保存时可为空，发布前必填 */
    requestSchema?: string;
    /** 出参定义，JSON Schema 文本，只描述响应体 data 字段；保存时可为空，发布前必填 */
    responseSchema?: string;
  };

  type AppPageReqVO = {
    /** 页码，从 1 开始 */
    pageNo: number;
    /** 每页条数，最大值为 200 */
    pageSize: number;
    /** 应用名称，模糊匹配 */
    appName?: string;
    /** 业务唯一标识，精确匹配 */
    appCode?: string;
    /** 启用状态：1=启用，2=禁用 */
    enabledStatus?: number;
  };

  type AppRespVO = {
    /** 主键 */
    id?: number;
    /** 业务唯一标识 */
    appCode?: string;
    /** 应用名称 */
    appName?: string;
    /** 应用凭证标识 */
    appKey?: string;
    /** 密钥，仅展示后4位，完整值仅在创建/重置时返回一次 */
    appSecret?: string;
    /** 启用状态：1=启用，2=禁用 */
    enabledStatus?: number;
    /** 描述 */
    description?: string;
    /** 创建人 */
    creator?: string;
    /** 创建时间 */
    createTime?: string;
    /** 更新人 */
    updater?: string;
    /** 更新时间 */
    updateTime?: string;
  };

  type AppSaveReqVO = {
    /** 主键，修改时必填 */
    id?: number;
    /** 业务唯一标识，创建时必填，修改时不可变更 */
    appCode: string;
    /** 应用名称 */
    appName: string;
    /** 描述 */
    description?: string;
  };

  type AppSecretRespVO = {
    /** 业务唯一标识 */
    appCode?: string;
    /** 应用凭证标识 */
    appKey?: string;
    /** 完整密钥，请妥善保存，此后仅展示后4位 */
    appSecret?: string;
  };

  type AppServiceGroupGrantReqVO = {
    /** 应用主键 */
    appId: number;
    /** 服务组主键 */
    groupId: number;
    /** 过期时间，不填表示永不过期 */
    expireAt?: string;
  };

  type AppServiceGroupRespVO = {
    /** 应用主键 */
    appId?: number;
    /** 服务组主键 */
    groupId?: number;
    /** 服务组名称 */
    groupName?: string;
    /** 过期时间，NULL表示永不过期 */
    expireAt?: string;
    /** 创建人 */
    creator?: string;
    /** 授权时间 */
    createTime?: string;
    /** 更新人 */
    updater?: string;
    /** 更新时间 */
    updateTime?: string;
  };

  type AppStatusReqVO = {
    /** 应用主键 */
    id: number;
    /** 启用状态：1=启用，2=禁用 */
    enabledStatus: number;
  };

  type AppTenantGrantReqVO = {
    /** 应用主键 */
    appId: number;
    /** 租户ID */
    tenantId: number;
    /** 过期时间，不填表示永不过期 */
    expireAt?: string;
  };

  type AppTenantRespVO = {
    /** 应用主键 */
    appId?: number;
    /** 租户ID */
    tenantId?: number;
    /** 过期时间，NULL表示永不过期 */
    expireAt?: string;
    /** 创建人 */
    creator?: string;
    /** 授权时间 */
    createTime?: string;
    /** 更新人 */
    updater?: string;
    /** 更新时间 */
    updateTime?: string;
  };

  type CommonResultApiRespVO = {
    code?: number;
    msg?: string;
    data?: ApiRespVO;
  };

  type CommonResultAppRespVO = {
    code?: number;
    msg?: string;
    data?: AppRespVO;
  };

  type CommonResultAppSecretRespVO = {
    code?: number;
    msg?: string;
    data?: AppSecretRespVO;
  };

  type CommonResultBoolean = {
    code?: number;
    msg?: string;
    data?: boolean;
  };

  type CommonResultListApiRespVO = {
    code?: number;
    msg?: string;
    data?: ApiRespVO[];
  };

  type CommonResultListAppServiceGroupRespVO = {
    code?: number;
    msg?: string;
    data?: AppServiceGroupRespVO[];
  };

  type CommonResultListAppTenantRespVO = {
    code?: number;
    msg?: string;
    data?: AppTenantRespVO[];
  };

  type CommonResultListPublicGroupRespVO = {
    code?: number;
    msg?: string;
    data?: PublicGroupRespVO[];
  };

  type CommonResultLong = {
    code?: number;
    msg?: string;
    data?: number;
  };

  type CommonResultPageResultApiRespVO = {
    code?: number;
    msg?: string;
    data?: PageResultApiRespVO;
  };

  type CommonResultPageResultAppRespVO = {
    code?: number;
    msg?: string;
    data?: PageResultAppRespVO;
  };

  type CommonResultPageResultPublicApiRespVO = {
    code?: number;
    msg?: string;
    data?: PageResultPublicApiRespVO;
  };

  type CommonResultPageResultServiceGroupRespVO = {
    code?: number;
    msg?: string;
    data?: PageResultServiceGroupRespVO;
  };

  type CommonResultPublicApiDetailRespVO = {
    code?: number;
    msg?: string;
    data?: PublicApiDetailRespVO;
  };

  type CommonResultServiceGroupRespVO = {
    code?: number;
    msg?: string;
    data?: ServiceGroupRespVO;
  };

  type getApiParams = {
    /** API 主键 */
    id: number;
  };

  type getAppParams = {
    /** 应用主键 */
    id: number;
  };

  type getGroupParams = {
    /** 服务组主键 */
    id: number;
  };

  type getPublishedApiDetailParams = {
    apiCode: string;
  };

  type listApisByGroupParams = {
    /** 服务组主键 */
    groupId: number;
  };

  type listServiceGroupsParams = {
    /** 应用主键 */
    appId: number;
  };

  type listTenantsParams = {
    /** 应用主键 */
    appId: number;
  };

  type PageResultApiRespVO = {
    /** 总量 */
    total: number;
    /** 数据 */
    list: ApiRespVO[];
  };

  type PageResultAppRespVO = {
    /** 总量 */
    total: number;
    /** 数据 */
    list: AppRespVO[];
  };

  type PageResultPublicApiRespVO = {
    /** 总量 */
    total: number;
    /** 数据 */
    list: PublicApiRespVO[];
  };

  type PageResultServiceGroupRespVO = {
    /** 总量 */
    total: number;
    /** 数据 */
    list: ServiceGroupRespVO[];
  };

  type PublicApiDetailRespVO = {
    /** 业务唯一标识 */
    apiCode?: string;
    /** API 名称 */
    name?: string;
    /** 请求路径，调用时前缀 /open */
    path?: string;
    /** HTTP 方法 */
    method?: string;
    /** 租户校验：1=需携带 X-Tenant-Id，2=无需 */
    tenantCheck?: number;
    /** 所属服务组 ID 列表 */
    groupIds?: number[];
    /** 描述 */
    description?: string;
    /** 入参定义，JSON Schema 文本；入参位置由 method 推导：GET=查询串，其余=请求体 */
    requestSchema?: string;
    /** 出参定义，JSON Schema 文本，只描述响应体 data 字段 */
    responseSchema?: string;
  };

  type PublicApiPageReqVO = {
    /** 页码，从 1 开始 */
    pageNo: number;
    /** 每页条数，最大值为 200 */
    pageSize: number;
    /** 关键词，模糊匹配名称 / 路径 / 描述 */
    keyword?: string;
    /** 服务组 ID，传入时仅返回该组下的已发布 API */
    groupId?: number;
  };

  type PublicApiRespVO = {
    /** 业务唯一标识 */
    apiCode?: string;
    /** API 名称 */
    name?: string;
    /** 请求路径，调用时前缀 /open */
    path?: string;
    /** HTTP 方法 */
    method?: string;
    /** 租户校验：1=需携带 tenant-id，2=无需 */
    tenantCheck?: number;
    /** 所属服务组 ID 列表 */
    groupIds?: number[];
    /** 描述 */
    description?: string;
  };

  type PublicGroupRespVO = {
    /** 服务组 ID */
    id?: number;
    /** 服务组名称 */
    name?: string;
    /** 该组下已发布 API 数量 */
    apiCount?: number;
  };

  type publishApiParams = {
    /** API 主键 */
    id: number;
  };

  type removeApiFromGroupParams = {
    /** 服务组主键 */
    groupId: number;
    /** API 主键 */
    apiId: number;
  };

  type resetSecretParams = {
    /** 应用主键 */
    id: number;
  };

  type revokeServiceGroupParams = {
    /** 应用主键 */
    appId: number;
    /** 服务组主键 */
    groupId: number;
  };

  type revokeTenantParams = {
    /** 应用主键 */
    appId: number;
    /** 租户ID */
    tenantId: number;
  };

  type ServiceGroupApiReqVO = {
    /** 服务组主键 */
    groupId: number;
    /** API 主键 */
    apiId: number;
  };

  type ServiceGroupPageReqVO = {
    /** 页码，从 1 开始 */
    pageNo: number;
    /** 每页条数，最大值为 200 */
    pageSize: number;
    /** 服务组名称，模糊匹配 */
    name?: string;
  };

  type ServiceGroupRespVO = {
    /** 主键 */
    id?: number;
    /** 服务组名称 */
    name?: string;
    /** 描述 */
    description?: string;
    /** 启用状态：1=启用，2=禁用 */
    enabledStatus?: number;
    /** 创建人 */
    creator?: string;
    /** 创建时间 */
    createTime?: string;
    /** 更新人 */
    updater?: string;
    /** 更新时间 */
    updateTime?: string;
  };

  type ServiceGroupSaveReqVO = {
    /** 主键，修改时必填 */
    id?: number;
    /** 服务组名称 */
    name: string;
    /** 描述 */
    description?: string;
  };

  type ServiceGroupStatusReqVO = {
    /** 服务组主键 */
    id: number;
    /** 启用状态：1=启用，2=禁用 */
    enabledStatus: number;
  };

  type unpublishApiParams = {
    /** API 主键 */
    id: number;
  };
}
