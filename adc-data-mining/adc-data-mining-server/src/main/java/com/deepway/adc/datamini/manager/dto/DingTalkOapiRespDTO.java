package com.deepway.adc.datamini.manager.dto;

/**
 * 钉钉 oapi 通用响应，统一暴露 errcode 供成功与 token 失效判断。
 */
public interface DingTalkOapiRespDTO {

    Integer getErrcode();

}
