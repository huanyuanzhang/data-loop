package com.deepway.adc.data.management.service.pipeline;

import com.deepway.adc.data.management.framework.rpc.pipeline.PipelinePlatformFeignClient;
import com.deepway.pipelineplatform.client.pipeline.PipelinePlatformResponse;
import com.deepway.pipelineplatform.client.pipeline.PipelineRunRemoteResponse;
import com.deepway.pipelineplatform.client.pipeline.StartPipelineRunByParametersRemoteRequest;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

/**
 * 通用流水线调用服务
 * 所有流水线调用统一使用此服务，不需要重复编写调用逻辑
 */
@Service
@Slf4j
@RequiredArgsConstructor
public class PipelineService {

    private final PipelinePlatformFeignClient pipelinePlatformFeignClient;

    /**
     * 通用触发流水线方法
     *
     * @param request 流水线请求（子类继承BasePipelineRequest实现自定义参数）
     * @return 流水线运行响应
     */
    public PipelineRunRemoteResponse start(BasePipelineRequest request) {
        if (request == null) {
            throw new IllegalArgumentException("request不能为空");
        }
        String pipelineId = request.getPipelineId();
        if (pipelineId == null || pipelineId.isBlank()) {
            throw new IllegalArgumentException("pipelineId不能为空");
        }

        log.info("[PipelineService#start] 触发流水线开始，pipelineId={}, operator={}, source={}",
                pipelineId, request.getOperator(), request.getSource());

        StartPipelineRunByParametersRemoteRequest startPipelineRunByParametersRemoteRequest = new StartPipelineRunByParametersRemoteRequest(
                request.toParameters(),
                request.getOperator(),
                request.getSource());
        log.info("PipelineService.start,startPipelineRequest:{}", startPipelineRunByParametersRemoteRequest);
        PipelinePlatformResponse<PipelineRunRemoteResponse> response =
                pipelinePlatformFeignClient.startPipelineRunByParameters(
                        pipelineId,
                        startPipelineRunByParametersRemoteRequest
                );
        log.info("PipelineService.start,response:{}", response);
        if (response == null) {
            throw new IllegalStateException("触发流水线失败: 响应为空，pipelineId=" + pipelineId);
        }
        if (!response.success()) {
            throw new IllegalStateException("触发流水线失败: " + response.message() + "，pipelineId=" + pipelineId);
        }
        if (response.data() == null) {
            throw new IllegalStateException("触发流水线失败: 响应数据为空，pipelineId=" + pipelineId);
        }

        log.info("[PipelineService#start] 触发流水线成功，pipelineId={}, instanceCode={}",
                pipelineId, response.data().instanceCode());
        return response.data();
    }

    /**
     * 取消流水线实例（仅需实例编码）
     *
     * @param instanceCode 流水线实例编码
     */
    public void cancel(String instanceCode) {
        if (instanceCode == null || instanceCode.isBlank()) {
            throw new IllegalArgumentException("instanceCode不能为空");
        }

        log.info("[PipelineService#cancel] 取消流水线实例开始，instanceCode={}", instanceCode);
        PipelinePlatformResponse<Object> response =
                pipelinePlatformFeignClient.cancelPipelineRun(instanceCode);
        log.info("PipelineService.cancel,response:{}", response);
        if (response == null) {
            throw new IllegalStateException("取消流水线失败: 响应为空，instanceCode=" + instanceCode);
        }
        if (!response.success()) {
            throw new IllegalStateException("取消流水线失败: " + response.message() + "，instanceCode=" + instanceCode);
        }
        log.info("[PipelineService#cancel] 取消流水线实例成功，instanceCode={}", instanceCode);
    }
}
