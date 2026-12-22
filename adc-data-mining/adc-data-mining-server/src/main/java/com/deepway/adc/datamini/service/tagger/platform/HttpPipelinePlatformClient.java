package com.deepway.adc.datamini.service.tagger.platform;

import com.deepway.adc.datamini.config.TaggerProperties;
import com.deepway.adc.datamini.service.support.DispatchGroupAssembler;
import com.deepway.pipelineplatform.client.pipeline.PipelinePlatformResponse;
import com.deepway.pipelineplatform.client.pipeline.PipelineRunRemoteClient;
import com.deepway.pipelineplatform.client.pipeline.PipelineRunRemoteResponse;
import com.deepway.pipelineplatform.client.pipeline.StartPipelineRunByParametersRemoteRequest;
import feign.FeignException;
import jakarta.annotation.PostConstruct;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * 流水线平台对接客户端（设计文档 §7：执行交给平台，本系统只登记 ID 与发起）
 * <p>
 * 发起：POST {baseUrl}/pipeline/api/v1/pipelines/{pipelineId}/runs/parameters，
 * 平台 201 受理后取 data.instanceCode 作为 pipeline_run_id 回记账本；
 * 报文契约（固定）：parameters.tasks = 逐 clip 任务项（vin/clip_no/taggers[{taggerKey, version}]），
 * 任务项由 {@link DispatchGroupAssembler#buildTaskItems} 装配；operator/source 经配置注入；
 * 发起通道（二选一，替换 dispatch 内调用即可切换）：{@link #httpDispatch} 直连 baseUrl 的 HTTP 调用；
 * {@link #feignDispatch} 经 OpenFeign 服务发现调用（PipelineRunRemoteClient，报文契约与 HTTP 版一致）；
 * 模拟：{@link #stubDispatch} 仅 local 环境自动启用（按 spring.profiles.active 判定，见 dispatch），
 * 反查：平台无 run 反查契约（暂不提供），run 是否结束仅凭平台回调判定（见 PipelineCallbackService）。
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class HttpPipelinePlatformClient {

    private final TaggerProperties taggerProperties;

    /** 流水线平台 OpenFeign 客户端（服务发现寻址，主类 @EnablePipelinePlatformClients 注册，见 feignDispatch） */
    private final PipelineRunRemoteClient pipelineRunRemoteClient;

    /** 当前激活 profile（spring.profiles.active，逗号分隔），local 环境走模拟通道（见 dispatch 路由） */
    @Value("${spring.profiles.active:}")
    private String activeProfiles;

    private RestClient restClient;

    @PostConstruct
    void initRestClient() {
        TaggerProperties.Platform platform = taggerProperties.getPlatform();
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(platform.getConnectTimeoutMs());
        factory.setReadTimeout(platform.getReadTimeoutMs());
        this.restClient = RestClient.builder()
                .baseUrl(platform.getBaseUrl())
                .requestFactory(factory)
                .build();
    }

    /**
     * 发起一次打标 run：一个 pipeline 一次调用，携带该组全部 clip 任务项（§5.2）
     * <p>
     * 通道路由：local 环境（spring.profiles.active 含 local）走 {@link #stubDispatch} 模拟，
     * 其余环境统一走 {@link #feignDispatch}
     */
    public DispatchResult dispatch(DispatchRequest request) {
        if (isLocalProfile()) {
            return stubDispatch(request);
        }
        return feignDispatch(request);
    }

    /** 是否 local 环境：spring.profiles.active 可能逗号分隔多值，逐项 trim 后精确匹配 */
    private boolean isLocalProfile() {
        if (activeProfiles == null) {
            return false;
        }
        for (String profile : activeProfiles.split(",")) {
            if ("local".equals(profile.trim())) {
                return true;
            }
        }
        return false;
    }

    /**
     * 平台侧已知流水线元信息（F2 只读同步，供绑定管理选择 pipeline_id）
     */
    public List<TaggerProperties.KnownPipeline> listKnownPipelines() {
        return taggerProperties.getPlatform().getKnownPipelines();
    }

    /**
     * 模拟发起：不发真实请求，返回伪 run ID，
     * 仅 local 环境自动启用（见 dispatch 路由），防止本地开发误调真实 pipeline
     */
    private DispatchResult stubDispatch(DispatchRequest request) {
        String runId = "STUB-" + UUID.randomUUID();
        log.info("[HttpPlatform] 模拟发起（未调用真实平台）, pipelineId={}, runId={}, taggerCodes={}, clipCount={}, idempotencyKey={}",
                request.getPipelineId(), runId, request.getTaggerCodes(), clipCount(request),
                request.getIdempotencyKey());
        return new DispatchResult(true, runId, null, "ACCEPTED");
    }

    /**
     * 真实发起：POST /pipeline/api/v1/pipelines/{pipelineId}/runs/parameters，
     * 外层遵循平台统一结构，data.instanceCode 即 pipeline_run_id
     */
    private DispatchResult httpDispatch(DispatchRequest request) {
        TaggerProperties.Platform platform = taggerProperties.getPlatform();
        RunParametersRequest body = new RunParametersRequest();
        body.setParameters(buildParameters(request));
        body.setOperator(platform.getOperator());
        body.setSource(platform.getSource());
        String path = platform.getDispatchPathTemplate();
        log.info("[HttpPlatform] 发起 pipeline run, pipelineId={}, taggerCodes={}, clipCount={}, idempotencyKey={}",
                request.getPipelineId(), request.getTaggerCodes(), clipCount(request),
                request.getIdempotencyKey());
        try {
            RunResponse response = restClient.post()
                    .uri(path, request.getPipelineId())
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(body)
                    .retrieve()
                    .body(RunResponse.class);
            if (response == null || !Boolean.TRUE.equals(response.getSuccess())
                    || response.getData() == null || response.getData().getInstanceCode() == null) {
                String error = describeResponse(response);
                log.warn("[HttpPlatform] 发起未被平台受理, pipelineId={}, resp={}", request.getPipelineId(), error);
                return new DispatchResult(false, null, error, response == null ? "UNKNOWN" : "REJECTED");
            }
            String runId = response.getData().getInstanceCode();
            log.info("[HttpPlatform] 发起成功, pipelineId={}, runId={}, platformStatus={}",
                    request.getPipelineId(), runId, response.getData().getStatus());
            return new DispatchResult(true, runId, null, "ACCEPTED");
        } catch (RestClientResponseException e) {
            log.warn("[HttpPlatform] 发起被平台拒绝, pipelineId={}, httpStatus={}, body={}",
                    request.getPipelineId(), e.getStatusCode().value(), e.getResponseBodyAsString());
            return new DispatchResult(false, null,
                    "平台拒绝(HTTP " + e.getStatusCode().value() + "): " + e.getResponseBodyAsString(),
                    e.getStatusCode().is5xxServerError() ? "UNKNOWN" : "REJECTED");
        } catch (Exception e) {
            log.warn("[HttpPlatform] 发起请求异常, pipelineId={}, path={}, error={}",
                    request.getPipelineId(), path, e.getMessage());
            return new DispatchResult(false, null, "发起 pipeline run 异常: " + e.getMessage(), "UNKNOWN");
        }
    }

    /**
     * 发起（Feign 版）：经服务发现调用 PipelineRunRemoteClient#startPipelineRunByParameters
     * （POST /api/v1/pipelines/{pipelineId}/runs/parameters），报文契约与 {@link #httpDispatch} 一致，
     * data.instanceCode 即 pipeline_run_id；超时/寻址由 Feign 与注册中心配置接管，不走 platform.baseUrl
     */
    private DispatchResult feignDispatch(DispatchRequest request) {
        TaggerProperties.Platform platform = taggerProperties.getPlatform();
        StartPipelineRunByParametersRemoteRequest body = new StartPipelineRunByParametersRemoteRequest(
                buildParameters(request), platform.getOperator(), platform.getSource());
        log.info("[FeignPlatform] 发起 pipeline run, pipelineId={}, taggerCodes={}, clipCount={}, idempotencyKey={}",
                request.getPipelineId(), request.getTaggerCodes(), clipCount(request),
                request.getIdempotencyKey());
        try {
            PipelinePlatformResponse<PipelineRunRemoteResponse> response =
                    pipelineRunRemoteClient.startPipelineRunByParameters(request.getPipelineId(), body);
            if (response == null || !response.success() || response.data() == null
                    || response.data().instanceCode() == null) {
                String error = describeFeignResponse(response);
                log.warn("[FeignPlatform] 发起未被平台受理, pipelineId={}, resp={}", request.getPipelineId(), error);
                return new DispatchResult(false, null, error, response == null ? "UNKNOWN" : "REJECTED");
            }
            String runId = response.data().instanceCode();
            log.info("[FeignPlatform] 发起成功, pipelineId={}, runId={}, platformStatus={}",
                    request.getPipelineId(), runId, response.data().status());
            return new DispatchResult(true, runId, null, "ACCEPTED");
        } catch (FeignException e) {
            log.warn("[FeignPlatform] 发起被平台拒绝, pipelineId={}, httpStatus={}, body={}",
                    request.getPipelineId(), e.status(), e.contentUTF8());
            return new DispatchResult(false, null,
                    "平台拒绝(HTTP " + e.status() + "): " + e.contentUTF8(),
                    e.status() >= 500 ? "UNKNOWN" : "REJECTED");
        } catch (Exception e) {
            log.warn("[FeignPlatform] 发起请求异常, pipelineId={}, error={}",
                    request.getPipelineId(), e.getMessage());
            return new DispatchResult(false, null, "发起 pipeline run 异常: " + e.getMessage(), "UNKNOWN");
        }
    }

    /**
     * 组装业务入参（平台发起契约固定结构）：parameters.tasks = 逐 clip 任务项
     * （vin / clip_no / taggers[{taggerKey, version}]），任务项由 DispatchGroupAssembler 装配
     */
    private Map<String, Object> buildParameters(DispatchRequest request) {
        Map<String, Object> parameters = new LinkedHashMap<>();
        parameters.put("tasks", request.getTasks());
        return parameters;
    }

    /** 报文任务项数（日志留痕用） */
    private static int clipCount(DispatchRequest request) {
        return request.getTasks() == null ? 0 : request.getTasks().size();
    }

    private String describeResponse(RunResponse response) {
        if (response == null) {
            return "平台响应体为空";
        }
        return "code=" + response.getCode() + ", message=" + response.getMessage()
                + ", instanceCode=" + (response.getData() == null ? null : response.getData().getInstanceCode());
    }

    /** Feign 版受理校验失败时的响应留痕（PipelinePlatformResponse 为 record，取值走访问器） */
    private String describeFeignResponse(PipelinePlatformResponse<PipelineRunRemoteResponse> response) {
        if (response == null) {
            return "平台响应体为空";
        }
        return "code=" + response.code() + ", message=" + response.message()
                + ", instanceCode=" + (response.data() == null ? null : response.data().instanceCode());
    }

    /** 发起请求（一个 pipeline 一次 run 的全部入参） */
    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class DispatchRequest {

        /** 流水线 ID */
        private String pipelineId;

        /** 组内 tagger_code 清单（组内去重；仅内部记账 run_ref 用，不进平台报文） */
        private List<String> taggerCodes;

        /** 平台报文 parameters.tasks：逐 clip 任务项（vin/clip_no/taggers，装配见 DispatchGroupAssembler#buildTaskItems） */
        private List<DispatchGroupAssembler.TaskItem> tasks;

        /** 幂等键（dispatch_batch.idempotency_key），日志留痕用；平台报文暂无对应字段 */
        private String idempotencyKey;
    }

    /** 发起结果 */
    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class DispatchResult {

        /** 是否发起成功（平台已受理） */
        private boolean success;

        /** 平台 run 实例 ID（成功时返回） */
        private String pipelineRunId;

        /** 失败原因（失败时返回） */
        private String errorMessage;

        /** 平台受理结论：ACCEPTED / REJECTED / UNKNOWN。UNKNOWN 只在本地等待窗口超时后收尾。 */
        private String acceptance;
    }

    /** 发起请求体（对齐平台契约：parameters/operator/source） */
    @Data
    static class RunParametersRequest {

        /** 业务入参（平台入口契约固定：tasks = 逐 clip 任务项，键名不开放配置） */
        private Map<String, Object> parameters;

        /** 调用人或系统标识（便于平台审计） */
        private String operator;

        /** 调用来源标识 */
        private String source;
    }

    /** 平台统一响应外层结构（success/code/message/data/timestamp/requestId） */
    @Data
    static class RunResponse {

        private Boolean success;

        private String code;

        private String message;

        private RunData data;
    }

    /** 平台统一响应 data（仅登记发起所需字段） */
    @Data
    static class RunData {

        /** run 实例 ID */
        private Long id;

        private String pipelineId;

        private Long definitionId;

        /** 实例编码，本系统登记为 pipeline_run_id */
        private String instanceCode;

        private String triggerType;

        private String status;

        private String startedAt;

        private String finishedAt;
    }
}
