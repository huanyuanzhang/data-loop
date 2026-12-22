package com.deepway.adc.datamini.enums;

import com.deepway.adc.framework.common.enums.RpcConstants;

/**
 * API 相关的枚举。
 */
public class ApiConstants {

    /**
     * 服务名。
     */
    public static final String NAME = "adc-data-mining";

    /**
     * RPC 服务前缀。框架只给 **.controller.admin.** 与 **.controller.app.** 自动加前缀，
     * 所以 RPC Controller 必须自己声明全路径，这里统一收口。
     */
    public static final String PREFIX = RpcConstants.RPC_API_PREFIX + "/mining";

}
