package com.deepway.adc.system.dal.dataobject.open;

import com.baomidou.mybatisplus.annotation.KeySequence;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.framework.mybatis.core.dataobject.BaseDO;
import com.deepway.adc.framework.tenant.core.aop.TenantIgnore;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.ToString;

/**
 * 开放平台 API 定义 DO，对应 {@code system_open_api} 表。
 *
 * <p>serviceName 与 serviceUrl 二选一，由 invokeType 决定；DO 层不加约束，校验在 Service。</p>
 */
@TableName("system_open_api")
@KeySequence("system_open_api_seq")
@TenantIgnore
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class ApiDO extends BaseDO {

    /** PostgreSQL 主键由 API 序列生成。 */
    @TableId
    private Long id;
    /** 业务唯一标识，创建后不可变更。 */
    private String apiCode;
    private String name;
    /** 对外路径，不含 /open 前缀。 */
    private String path;
    /** HTTP 方法：GET/POST/PUT/DELETE。 */
    private String method;
    /** 调用类型，见 {@link com.deepway.adc.system.enums.open.InvokeTypeEnum}。 */
    private String invokeType;
    /** Nacos 服务名，仅 invokeType = FEIGN 时使用。 */
    private String serviceName;
    /** 后端地址，仅 host:port，路径由 path 承担；仅 invokeType = HTTP 时使用。 */
    private String serviceUrl;
    /** 转发超时，单位毫秒。 */
    private Integer timeoutMs;
    /** 发布状态，见 {@link com.deepway.adc.system.enums.open.PublishedStatusEnum}。 */
    private Integer publishedStatus;
    /** 租户校验，见 {@link com.deepway.adc.system.enums.open.TenantCheckEnum}。 */
    private Integer tenantCheck;
    /** 外网是否展示，见 {@link com.deepway.adc.system.enums.open.ExternalVisibleEnum}；不展示仍可被网关转发调用。 */
    private Integer externalVisible;
    private String description;
    /** 入参定义，JSON Schema 文本；位置由 method 推导，网关不据此校验。 */
    private String requestSchema;
    /** 出参定义，JSON Schema 文本，只描述响应体 data 字段。 */
    private String responseSchema;
}
