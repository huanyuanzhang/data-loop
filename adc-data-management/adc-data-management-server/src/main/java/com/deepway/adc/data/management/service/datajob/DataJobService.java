package com.deepway.adc.data.management.service.datajob;

import com.deepway.adc.data.management.service.datajob.constant.BizConstant;
import com.deepway.adc.data.management.service.datajob.entity.DataJobReqDO;
import com.deepway.adc.data.management.service.datajob.enums.JobType;
import com.deepway.adc.data.management.service.datajob.enums.RawDataCarType;
import com.deepway.adc.data.management.service.datajob.enums.ReqJobOrigin;
import com.deepway.adc.data.management.service.datajob.enums.SceneType;
import com.deepway.adc.data.management.service.datajob.manager.DataJobDispatchManager;
import com.deepway.adc.data.management.service.datajob.model.DataJobCreateRequest;
import com.deepway.adc.data.management.service.datajob.model.DataJobCreateResponse;
import com.deepway.adc.data.management.service.datajob.model.TimeSliceParam;
import com.deepway.adc.data.management.service.datajob.repository.DataJobReqRepository;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Service;

import jakarta.annotation.Resource;

import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.Date;

/**
 * 数据作业 Service — 复刻自 autodrive-data-platform DataJobService.createJob
 * <p>
 * 核心流程：参数验证 → 查重 → 持久化到 data_job_req → 触发分发（简化为日志记录）
 */
@Service
@Slf4j
public class DataJobService {

    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper();

    @Resource
    private DataJobReqRepository dataJobReqRepository;

    @Resource
    private DataJobDispatchManager dataJobDispatchManager;

    /**
     * 创建作业 — 完整复刻 data-platform DataJobService.createJob
     */
    public DataJobCreateResponse createJob(DataJobCreateRequest jobReq) {
        log.info("createJob: accept req={}", jobReq);

        validateAndFillParam(jobReq);

        log.info("createJob: reqJobId={}, origin={}, carId={}, dataDay={}, sceneType={}, jobType={}",
                jobReq.getReqJobId(), jobReq.getReqJobOrigin(), jobReq.getRawDataCarId(),
                jobReq.getRawDataDay(), jobReq.getSceneType(), jobReq.getJobType());

        DataJobReqDO existingReq = dataJobReqRepository.lockByReqJobIdForUpdate(jobReq.getReqJobId());
        if (existingReq != null) {
            log.info("createJob: reqJobId already exists, id={}, status={}", existingReq.getId(), existingReq.getStatus());
            return DataJobCreateResponse.builder()
                    .id(existingReq.getId())
                    .reqJobId(jobReq.getReqJobId())
                    .status(existingReq.getStatus())
                    .build();

        }

        DataJobReqDO reqDO = DataJobReqDO.builder()
                .reqJobId(jobReq.getReqJobId())
                .reqJobOrigin(jobReq.getReqJobOrigin())
                .jobName(jobReq.getJobName())
                .sceneType(jobReq.getSceneType())
                .jobType(jobReq.getJobType())
                .param(toJson(jobReq.getParam()))
                .rawDataDay(jobReq.getRawDataDay())
                .rawDataCarId(jobReq.getRawDataCarId())
                .rawDataCarType(jobReq.getRawDataCarType())
                .rawDataPattern(jobReq.getRawDataPattern())
                .reqJobTime(new Date())
                .jobVersion(0)
                .jobCount(0)
                .status(BizConstant.DataJobReq.STATUS_INIT)
                .build();

        dataJobReqRepository.save(reqDO);
        log.info("createJob: saved req, id={}, reqJobId={}", reqDO.getId(), reqDO.getReqJobId());

        try {
            dataJobDispatchManager.dispatchReqJob(reqDO);
        } catch (Exception e) {
            log.error("createJob: dispatch failed, reqJobId={}, error={}", jobReq.getReqJobId(), e.getMessage(), e);
            throw new RuntimeException("系统执行错误", e);
        }

        return DataJobCreateResponse.builder()
                .id(reqDO.getId())
                .reqJobId(jobReq.getReqJobId())
                .status(reqDO.getStatus())
                .build();
    }

    /**
     * 参数验证与默认值填充 — 复刻自 DataJobCreateBO.validateFillParam
     */
    private void validateAndFillParam(DataJobCreateRequest request) {
        // 填充默认值
        if (StringUtils.isEmpty(request.getReqJobOrigin())) {
            request.setReqJobOrigin(ReqJobOrigin.Web.getCode());
        }
        if (ReqJobOrigin.fromCode(request.getReqJobOrigin()) == null) {
            throw new IllegalArgumentException("reqJobOrigin unrealized");
        }
        if (StringUtils.isEmpty(request.getRawDataCarType())) {
            request.setRawDataCarType(RawDataCarType.VIN.getCode());
        }
        if (RawDataCarType.fromCode(request.getRawDataCarType()) == null) {
            throw new IllegalArgumentException("rawDataCarType unrealized");
        }

        // rawDataDay 校验
        if (request.getRawDataDay() == null) {
            throw new IllegalArgumentException("rawDataDay required");
        }

        // SceneType 验证
        Integer sceneTypeCode = request.getSceneType();
        SceneType sceneType = SceneType.fromCode(sceneTypeCode);
        if (sceneType == null) {
            throw new IllegalArgumentException("sceneType unrealized");
        }

        // 根据 SceneType 处理 param 并自动填充 jobType
        switch (sceneType) {
            case TIME_SLICE:
                if (request.getJobType() == null) {
                    request.setJobType(JobType.TIME_SLICE.getCode());
                }
                break;
            case RULE_SLICE:
                if (request.getJobType() == null) {
                    request.setJobType(JobType.RULE_SLICE.getCode());
                }
                break;
            case POINT_SLICE:
                if (request.getJobType() == null) {
                    request.setJobType(JobType.POINT_SLICE.getCode());
                }
                break;
            default:
                throw new IllegalArgumentException("sceneType unrealized");
        }

        if (request.getJobType() == null) {
            throw new IllegalArgumentException("jobType required");
        }
        JobType jobTypeEnum = JobType.fromCodeAndSceneType(request.getJobType(), sceneTypeCode);
        if (jobTypeEnum == null) {
            throw new IllegalArgumentException("jobType unrealized");
        }
    }

    private <T> T convertParam(Object paramObj, Class<T> clazz) {
        try {
            return OBJECT_MAPPER.convertValue(paramObj, clazz);
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("param convert to " + clazz.getSimpleName() + " failed", e);
        }
    }

    private String toJson(Object obj) {
        try {
            return OBJECT_MAPPER.writeValueAsString(obj);
        } catch (JsonProcessingException e) {
            throw new RuntimeException("JSON serialize failed", e);
        }
    }
}
