package com.deepway.adc.data.management.framework.rpc.portal;

import lombok.Data;

/**
 * Portal 系统用户信息（仅取数据集创建人展示所需字段）
 */
@Data
public class PortalUserResp {

    /**
     * 用户 ID
     */
    private Long id;

    /**
     * 用户昵称
     */
    private String nickname;

}
