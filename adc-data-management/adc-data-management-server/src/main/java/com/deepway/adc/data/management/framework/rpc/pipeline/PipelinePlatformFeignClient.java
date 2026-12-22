package com.deepway.adc.data.management.framework.rpc.pipeline;

import com.deepway.pipelineplatform.client.pipeline.PipelinePlatformResponse;
import com.deepway.pipelineplatform.client.pipeline.PipelineRunRemoteResponse;
import com.deepway.pipelineplatform.client.pipeline.StartPipelineRunByParametersRemoteRequest;
import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;

/**
 * 流水线平台自定义Feign客户端（直接复用jar包中的请求/响应类）
 */
@FeignClient(name = "${pipeline-platform.client.service-name:pipeline-platform}",
        url = "${pipeline-platform.client.url:}")
public interface PipelinePlatformFeignClient {

    /**
     * 根据参数启动流水线运行
     */
    @PostMapping("/api/v1/pipelines/{pipelineId}/runs/parameters")
    PipelinePlatformResponse<PipelineRunRemoteResponse> startPipelineRunByParameters(
            @PathVariable("pipelineId") String pipelineId,
            @RequestBody StartPipelineRunByParametersRemoteRequest request
    );

    /**
     * 取消流水线实例（仅需实例编码）。
     */
    @PostMapping("/api/v1/pipeline-instances/by-code/{instanceCode}/force-finish")
    PipelinePlatformResponse<Object> cancelPipelineRun(@PathVariable("instanceCode") String instanceCode);
}
