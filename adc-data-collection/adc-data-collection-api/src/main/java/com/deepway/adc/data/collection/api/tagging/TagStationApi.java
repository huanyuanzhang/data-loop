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
import com.deepway.adc.data.collection.enums.ApiConstants;
import com.deepway.adc.framework.common.pojo.CommonResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;

import java.util.List;

/**
 * 外网打标台 RPC 服务契约。路径与请求体由本接口声明，server 端 TagStationApiImpl 继承映射并实现。
 *
 * <p>经 adc-open 网关按 path 转发暴露给外部打标人员，访问控制由「访问码 + stationToken」双层承担，
 * 不走平台登录态。前缀走 adc-common 的 rpc-api 约定 {@link ApiConstants#RPC_PREFIX}（已 permitAll、免租户）。</p>
 */
@FeignClient(name = ApiConstants.NAME)
@Tag(name = "RPC 服务 - 外网打标台")
public interface TagStationApi {

    String PREFIX = ApiConstants.RPC_PREFIX + "/tagging-station";

    @PostMapping(PREFIX + "/login")
    @Operation(summary = "访问码登录，签发会话令牌")
    CommonResult<TagStationLoginRespDTO> login(@Valid @RequestBody TagStationLoginReqDTO reqDTO);

    @PostMapping(PREFIX + "/open-task")
    @Operation(summary = "选车打开作业")
    CommonResult<TagStationOpenTaskRespDTO> openTask(@Valid @RequestBody TagStationOpenTaskReqDTO reqDTO);

    @GetMapping(PREFIX + "/panel")
    @Operation(summary = "拉取打标面板")
    CommonResult<TagStationPanelRespDTO> panel(@RequestParam("stationToken") String stationToken);

    @GetMapping(PREFIX + "/clock")
    @Operation(summary = "获取服务端时钟")
    CommonResult<TagStationClockRespDTO> clock(@RequestParam("stationToken") String stationToken);

    @PostMapping(PREFIX + "/start")
    @Operation(summary = "开始打点")
    CommonResult<TagStationStartRespDTO> start(@Valid @RequestBody TagStationStartReqDTO reqDTO);

    @PostMapping(PREFIX + "/stop")
    @Operation(summary = "停止打点并结算记录")
    CommonResult<TagStationRecordRespDTO> stop(@Valid @RequestBody TagStationStopReqDTO reqDTO);

    @PostMapping(PREFIX + "/manual-record")
    @Operation(summary = "手工补录记录")
    CommonResult<TagStationRecordRespDTO> addManualRecord(@Valid @RequestBody TagStationManualRecordReqDTO reqDTO);

    @GetMapping(PREFIX + "/record-list")
    @Operation(summary = "当前作业记录列表")
    CommonResult<List<TagStationRecordRespDTO>> recordList(@RequestParam("stationToken") String stationToken);

    @PostMapping(PREFIX + "/delete-record")
    @Operation(summary = "删除打标记录")
    CommonResult<Boolean> deleteRecord(@Valid @RequestBody TagStationDeleteRecordReqDTO reqDTO);

    @PostMapping(PREFIX + "/submit")
    @Operation(summary = "提交作业")
    CommonResult<TagStationSubmitRespDTO> submit(@Valid @RequestBody TagStationSubmitReqDTO reqDTO);

    @PostMapping(PREFIX + "/logout")
    @Operation(summary = "登出")
    CommonResult<Boolean> logout(@RequestParam("stationToken") String stationToken);

}
