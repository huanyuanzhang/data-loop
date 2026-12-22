package com.deepway.adc.data.collection.api.tagging;

import com.deepway.adc.data.collection.api.tagging.dto.TagStationClockRespDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationDeleteRecordReqDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationLoginReqDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationLoginRespDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationManualRecordReqDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationOpenTaskReqDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationOpenTaskRespDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationPanelRespDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationRecordRespDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationStartReqDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationStartRespDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationStopReqDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationSubmitReqDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationSubmitRespDTO;
import com.deepway.adc.data.collection.service.tagging.TagStationService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

/**
 * 外网打标台 RPC 服务实现，路径、请求体与校验由 {@link TagStationApi} 声明，本类继承映射不重复标注。
 *
 * <p>经 adc-open 网关按 path 转发暴露给外部打标人员；Controller 只做统一响应封装，业务全部委派 {@link TagStationService}。</p>
 */
@RestController // 提供 RESTful API 接口，给网关转发与 Feign 调用
@Validated
@Slf4j
public class TagStationApiImpl implements TagStationApi {

    @Resource
    private TagStationService tagStationService;

    @Override
    public CommonResult<TagStationLoginRespDTO> login(TagStationLoginReqDTO reqDTO) {
        return success(tagStationService.login(reqDTO));
    }

    @Override
    public CommonResult<TagStationOpenTaskRespDTO> openTask(TagStationOpenTaskReqDTO reqDTO) {
        return success(tagStationService.openTask(reqDTO));
    }

    @Override
    public CommonResult<TagStationPanelRespDTO> panel(String stationToken) {
        return success(tagStationService.panel(stationToken));
    }

    @Override
    public CommonResult<TagStationClockRespDTO> clock(String stationToken) {
        return success(tagStationService.clock(stationToken));
    }

    @Override
    public CommonResult<TagStationStartRespDTO> start(TagStationStartReqDTO reqDTO) {
        return success(tagStationService.start(reqDTO));
    }

    @Override
    public CommonResult<TagStationRecordRespDTO> stop(TagStationStopReqDTO reqDTO) {
        return success(tagStationService.stop(reqDTO));
    }

    @Override
    public CommonResult<TagStationRecordRespDTO> addManualRecord(TagStationManualRecordReqDTO reqDTO) {
        return success(tagStationService.addManualRecord(reqDTO));
    }

    @Override
    public CommonResult<List<TagStationRecordRespDTO>> recordList(String stationToken) {
        return success(tagStationService.recordList(stationToken));
    }

    @Override
    public CommonResult<Boolean> deleteRecord(TagStationDeleteRecordReqDTO reqDTO) {
        return success(tagStationService.deleteRecord(reqDTO));
    }

    @Override
    public CommonResult<TagStationSubmitRespDTO> submit(TagStationSubmitReqDTO reqDTO) {
        return success(tagStationService.submit(reqDTO));
    }

    @Override
    public CommonResult<Boolean> logout(String stationToken) {
        tagStationService.logout(stationToken);
        return success(true);
    }
}
