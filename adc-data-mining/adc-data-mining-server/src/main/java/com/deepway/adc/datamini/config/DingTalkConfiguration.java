package com.deepway.adc.datamini.config;

import com.deepway.adc.datamini.manager.dingtalk.DingTalkOapiFeignClient;
import com.deepway.adc.datamini.manager.dingtalk.DingTalkTokenFeignClient;
import org.springframework.cloud.openfeign.EnableFeignClients;
import org.springframework.context.annotation.Configuration;

/**
 * 钉钉 Feign 客户端注册配置。
 * <p>
 * 本项目主类未启用 @EnableFeignClients（框架 rpc starter 仅注册自身 clients），
 * 钉钉两个直连 URL 客户端在此显式注册。
 */
@Configuration(proxyBeanMethods = false)
@EnableFeignClients(clients = {DingTalkTokenFeignClient.class, DingTalkOapiFeignClient.class})
public class DingTalkConfiguration {
}
