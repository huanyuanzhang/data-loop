package com.deepway.adc.data.collection.enums;

import com.deepway.adc.framework.common.enums.RpcConstants;

public interface ApiConstants {

    String NAME = "adc-data-collection";

    String PREFIX = "/data/collection";

    /**
     * RPC（Feign）契约统一前缀，对齐 adc-common 的 {@link RpcConstants#RPC_API_PREFIX} 约定。
     *
     * <p>框架只给 {@code **.controller.admin.**} 与 {@code **.controller.app.**} 自动加前缀，
     * RPC 契约必须自己声明全路径。对外打标台等 Feign 接口一律挂在本前缀下，与业务管理接口隔离。</p>
     */
    String RPC_PREFIX = RpcConstants.RPC_API_PREFIX + "/collection";

}
