package com.deepway.adc.datamini.service;

import com.deepway.adc.datamini.controller.vo.share.ShareConditionReqVO;

import java.util.Map;

/**
 * 短链条件分享服务（预留）
 * <p>
 * 当前为内存占位实现，后续接入持久化存储时只改 Impl，Controller 与前端契约不动。
 */
public interface ShareConditionService {

    /**
     * 创建条件分享短链
     *
     * @return {@code {"shareId": "xxx"}}，保持改造前的响应结构
     */
    Map<String, String> createShare(ShareConditionReqVO request);

    /**
     * 按短链 ID 取回分享条件
     * <p>失败：404（分享条件不存在）
     */
    ShareConditionReqVO getShare(String shareId);
}
