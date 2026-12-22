package com.deepway.adc.data.collection.controller.admin.trigger;

import com.alibaba.fastjson.JSONObject;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.*;
import com.deepway.adc.data.collection.dal.dataobject.trigger.*;
import com.deepway.adc.data.collection.service.trigger.TriggerConfigService;
import com.deepway.adc.data.collection.service.trigger.TriggerEventService;
import com.deepway.adc.data.collection.service.trigger.TriggerKafkaUpstreamServiceImpl;
import com.deepway.adc.data.collection.service.trigger.TriggerReleaseService;
import com.deepway.adc.data.collection.service.trigger.TriggerUploadService;
import com.deepway.adc.data.collection.service.trigger.TriggerVehicleSoftwareVersionService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.security.core.LoginUser;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDateTime;
import java.util.List;

import static com.deepway.adc.framework.common.util.date.DateUtils.FORMAT_YEAR_MONTH_DAY_HOUR_MINUTE_SECOND;
import static com.deepway.adc.framework.common.pojo.CommonResult.success;
import static com.deepway.adc.framework.security.core.util.SecurityFrameworkUtils.getLoginUser;

@Slf4j
@Tag(name = "管理后台 - Trigger 前端查询")
@RestController
@RequestMapping("/collection/trigger")
@Validated
@RequiredArgsConstructor
public class TriggerController {

    private final TriggerConfigService triggerConfigService;
    private final TriggerReleaseService triggerReleaseService;
    private final TriggerEventService triggerEventService;
    private final TriggerUploadService triggerUploadService;
    private final TriggerKafkaUpstreamServiceImpl triggerKafkaUpstreamService;
    private final TriggerVehicleSoftwareVersionService vehicleSoftwareVersionService;

    // ==================== Trigger Def ====================

    @GetMapping("/defs")
    @Operation(summary = "查询 Trigger 规则列表")
    public CommonResult<PageResult<TriggerDefDO>> listTriggerDefs(@Valid TriggerDefPageReqVO reqVO) {
        return success(triggerConfigService.listTriggerDefs(reqVO));
    }

    @PostMapping("/defs")
    @Operation(summary = "创建 Trigger 规则")
    public CommonResult<TriggerDefDO> createTriggerDef(@Valid @RequestBody TriggerDefReqVO reqVO) {
        return success(triggerConfigService.createTriggerDef(reqVO));
    }

    @PutMapping("/defs/{id}")
    @Operation(summary = "更新 Trigger 规则")
    public CommonResult<TriggerDefDO> updateTriggerDef(@PathVariable Long id,
                                                       @Valid @RequestBody TriggerDefReqVO reqVO) {
        return success(triggerConfigService.updateTriggerDef(id, reqVO));
    }

    @DeleteMapping("/defs/{id}")
    @Operation(summary = "删除 Trigger 规则")
    public CommonResult<Void> deleteTriggerDef(@PathVariable Long id) {
        triggerConfigService.deleteTriggerDef(id);
        return success(null);
    }

    // ==================== Trigger Def Version ====================

    @PostMapping("/defs/versions")
    @Operation(summary = "创建规则版本")
    public CommonResult<TriggerDefVersionDO> createDefVersion(@Valid @RequestBody TriggerDefVersionReqVO reqVO) {
        return success(triggerConfigService.createDefVersion(reqVO));
    }

    @PutMapping("/defs/versions/{id}")
    @Operation(summary = "更新规则版本")
    public CommonResult<TriggerDefVersionDO> updateDefVersion(@PathVariable Long id,
                                                               @Valid @RequestBody TriggerDefVersionUpdateReqVO reqVO) {
        return success(triggerConfigService.updateDefVersion(id, reqVO));
    }

    @GetMapping("/defs/versions")
    @Operation(summary = "分页查询规则版本")
    public CommonResult<PageResult<TriggerDefVersionDO>> listDefVersions(@Valid TriggerDefVersionPageReqVO reqVO) {
        return success(triggerConfigService.listDefVersions(reqVO));
    }

    // ==================== Trigger Config ====================

    @GetMapping("/configs")
    @Operation(summary = "查询 Trigger 配置列表")
    public CommonResult<PageResult<TriggerConfigDO>> listTriggerConfigs(@Valid TriggerConfigPageReqVO reqVO) {
        return success(triggerConfigService.listTriggerConfigs(reqVO));
    }

    @PostMapping("/configs")
    @Operation(summary = "创建 Trigger 配置")
    public CommonResult<TriggerConfigDO> createTriggerConfig(@Valid @RequestBody TriggerConfigReqVO reqVO) {
        return success(triggerConfigService.createTriggerConfig(reqVO));
    }

    @PutMapping("/configs/{id}")
    @Operation(summary = "更新 Trigger 配置")
    public CommonResult<TriggerConfigDO> updateTriggerConfig(@PathVariable Long id,
                                                              @Valid @RequestBody TriggerConfigReqVO reqVO) {
        return success(triggerConfigService.updateTriggerConfig(id, reqVO));
    }

    @DeleteMapping("/configs/{id}")
    @Operation(summary = "删除 Trigger 配置")
    public CommonResult<Void> deleteTriggerConfig(@PathVariable Long id) {
        triggerConfigService.deleteTriggerConfig(id);
        return success(null);
    }

    @PostMapping("/configs/copy")
    @Operation(summary = "复制 Trigger 配置（基于源配置创建新车型/软件版本的配置）")
    public CommonResult<TriggerConfigDO> copyTriggerConfig(@Valid @RequestBody TriggerConfigCopyReqVO reqVO) {
        return success(triggerConfigService.copyTriggerConfig(reqVO));
    }

    // ==================== Trigger Config Version ====================
    @PostMapping("/configs/versions")
    @Operation(summary = "创建配置版本")
    public CommonResult<TriggerConfigVersionDO> createConfigVersion(@Valid @RequestBody TriggerConfigVersionReqVO reqVO) {

        return success(triggerConfigService.createConfigVersions(reqVO));
    }

    @PostMapping("/configs/versions/import")
    @Operation(summary = "JSON 导入配置版本（从导入的 configJson 中提取配置内容生成新版本）")
    public CommonResult<TriggerConfigVersionDO> importConfigVersion(@Valid @RequestBody TriggerConfigVersionImportReqVO reqVO) {
        return success(triggerConfigService.importConfigVersion(reqVO));
    }

    @PutMapping("/configs/versions/{id}")
    @Operation(summary = "更新配置版本")
    public CommonResult<TriggerConfigVersionDO> updateConfigVersion(@PathVariable Long id,
                                                                    @Valid @RequestBody TriggerConfigVersionUpdateReqVO reqVO) {
        return success(triggerConfigService.updateConfigVersion(id, reqVO));
    }

    @GetMapping("/configs/versions")
    @Operation(summary = "分页查询配置版本")
    public CommonResult<PageResult<TriggerConfigVersionDO>> listConfigVersions(@Valid TriggerConfigVersionPageReqVO reqVO) {
        return success(triggerConfigService.listConfigVersions(reqVO));
    }

    @PostMapping("/configs/versions/rollback")
    @Operation(summary = "回滚配置版本")
    public CommonResult<TriggerConfigVersionDO> rollbackConfig(@Valid @RequestBody TriggerRollbackReqVO reqVO) {
        return success(triggerConfigService.rollbackConfig(reqVO));
    }

    // ==================== Trigger Vehicle Software Version ====================

    @GetMapping("/vehicles/software-versions")
    @Operation(summary = "查询车辆软件版本列表")
    public CommonResult<List<String>> listVehicleSoftwareVersions() {
        return success(vehicleSoftwareVersionService.listSoftwareVersions());
    }

    // ==================== Trigger Config Delivery ====================

    @PostMapping("/configs/versions/gray-release")
    @Operation(summary = "灰度发布配置版本（新建批次，进入灰度阶段）")
    public CommonResult<List<TriggerConfigDeliveryDO>> grayReleaseConfigVersion(@Valid @RequestBody TriggerReleaseReqVO reqVO) {
        return success(triggerReleaseService.grayReleaseConfigVersion(reqVO.getConfigId(), reqVO.getVersion(), reqVO));
    }

    @PostMapping("/configs/versions/formal-release")
    @Operation(summary = "正式发布配置版本（同一批次由灰度阶段推进到正式阶段）")
    public CommonResult<List<TriggerConfigDeliveryDO>> formalReleaseConfigVersion(@Valid @RequestBody TriggerFormalReleaseReqVO reqVO) {
        return success(triggerReleaseService.formalReleaseConfigVersion(reqVO));
    }

    @GetMapping("/configs/deliveries")
    @Operation(summary = "查询单车配置下发记录")
    public CommonResult<List<TriggerConfigDeliveryDO>> listConfigDeliveries(
            @RequestParam(required = false) String configId,
            @RequestParam(required = false) String vehicleId,
            @RequestParam(required = false) String vehicleType,
            @RequestParam(required = false) String deliveryStatus,
            @RequestParam(required = false) @DateTimeFormat(pattern = FORMAT_YEAR_MONTH_DAY_HOUR_MINUTE_SECOND) LocalDateTime sentAtStart,
            @RequestParam(required = false) @DateTimeFormat(pattern = FORMAT_YEAR_MONTH_DAY_HOUR_MINUTE_SECOND) LocalDateTime sentAtEnd) {
        return success(triggerReleaseService.listConfigDeliveries(configId, vehicleId, vehicleType, deliveryStatus, sentAtStart, sentAtEnd));
    }

    @GetMapping("/configs/releases")
    @Operation(summary = "分页查询配置发布批次")
    public CommonResult<PageResult<TriggerConfigReleaseDO>> listConfigReleases(@Valid TriggerConfigReleasePageReqVO reqVO) {
        return success(triggerReleaseService.listConfigReleases(reqVO));
    }

    @PostMapping("/configs/releases/{releaseBatch}/pause")
    @Operation(summary = "手动暂停配置发布批次")
    public CommonResult<TriggerConfigReleaseDO> pauseConfigRelease(
            @PathVariable String releaseBatch,
            @RequestBody(required = false) TriggerReleasePauseReqVO reqVO) {
        String reason = reqVO == null ? null : reqVO.getReason();
        return success(triggerReleaseService.pauseConfigRelease(releaseBatch, reason));
    }

    @PostMapping("/configs/releases/{releaseBatch}/finish")
    @Operation(summary = "手动结束配置发布批次（灰度/正式阶段均可，批次状态置为发布结束）")
    public CommonResult<TriggerConfigReleaseDO> finishConfigRelease(
            @PathVariable String releaseBatch,
            @RequestBody(required = false) TriggerReleaseFinishReqVO reqVO) {
        String reason = reqVO == null ? null : reqVO.getReason();
        return success(triggerReleaseService.finishConfigRelease(releaseBatch, reason));
    }

    @PostMapping("/configs/releases/{releaseBatch}/rollback")
    @Operation(summary = "回滚配置发布批次（按每车发布时快照的回滚配置再下发一次）")
    public CommonResult<List<TriggerConfigDeliveryDO>> rollbackConfigRelease(
            @PathVariable String releaseBatch,
            @RequestBody(required = false) TriggerReleaseRollbackReqVO reqVO) {
        return success(triggerReleaseService.rollbackConfigRelease(releaseBatch, reqVO));
    }

    @GetMapping("/configs/releases/{releaseBatch}/rollback/deliveries")
    @Operation(summary = "查询发布批次回滚阶段单车下发记录")
    public CommonResult<List<TriggerConfigDeliveryDO>> listRollbackDeliveries(@PathVariable String releaseBatch) {
        return success(triggerReleaseService.listRollbackDeliveries(releaseBatch));
    }

    @GetMapping("/configs/releases/{releaseBatch}/stage-summary")
    @Operation(summary = "查询发布批次灰度/正式阶段车辆状态汇总")
    public CommonResult<TriggerReleaseStageSummaryRespVO> getReleaseStageSummary(@PathVariable String releaseBatch) {
        return success(triggerReleaseService.getReleaseStageSummary(releaseBatch));
    }

    @GetMapping("/configs/releases/{releaseBatch}/deliveries")
    @Operation(summary = "分页查询发布批次下发记录")
    public CommonResult<PageResult<TriggerConfigDeliveryDO>> listConfigReleaseDeliveries(
            @PathVariable String releaseBatch,
            @Valid TriggerConfigDeliveryPageReqVO reqVO) {
        reqVO.setReleaseBatch(releaseBatch);
        return success(triggerReleaseService.listConfigDeliveries(reqVO));
    }

    // ==================== Trigger Event ====================

    @GetMapping({"/events"})
    @Operation(summary = "查询 Trigger 事件")
    public CommonResult<PageResult<TriggerEventDO>> listTriggerEvents(@Valid TriggerEventPageReqVO reqVO) {
        return success(triggerEventService.listTriggerEvents(reqVO));
    }

    @GetMapping("/events/{eventId}/detail")
    @Operation(summary = "查询 Trigger 事件详情面板")
    public CommonResult<TriggerEventDetailRespVO> getTriggerEventDetail(@PathVariable String eventId) {
        return success(triggerEventService.getTriggerEventDetail(eventId));
    }

    @PostMapping("/trigger-events/{eventId}/upload-task")
    @Operation(summary = "重新上传（基于事件当前任务重新下发待上传文件列表）")
    public CommonResult<TriggerUploadTaskDO> resendUploadAuth(@PathVariable String eventId,
                                                              @RequestBody(required = false) TriggerUploadTaskReqVO reqVO) {
        return success(triggerUploadService.resendUploadAuth(eventId, reqVO == null ? new TriggerUploadTaskReqVO() : reqVO));
    }

    @PostMapping("/trigger-events/{eventId}/resend-files")
    @Operation(summary = "文件级别重新上传（按指定文件路径重新下发待上传文件列表，下发协议与任务级重传一致）")
    public CommonResult<TriggerUploadTaskDO> resendUploadFiles(@PathVariable String eventId,
                                                               @Valid @RequestBody TriggerResendFilesReqVO reqVO) {
        return success(triggerUploadService.resendUploadFiles(eventId, reqVO.getFilePaths()));
    }

    @PostMapping("/trigger-events/{eventId}/send-data-lake")
    @Operation(summary = "手动数据入湖（不等全部文件上传完成，将当前已完成文件立即入湖）")
    public CommonResult<Integer> manualSendDataLake(@PathVariable String eventId) {
        return success(triggerUploadService.manualSendDataLake(eventId));
    }

    @GetMapping("/tasks")
    @Operation(summary = "分页查询上传任务")
    public CommonResult<PageResult<TriggerUploadTaskDO>> listUploadTasks(@Valid TriggerUploadTaskPageReqVO reqVO) {
        return success(triggerUploadService.listUploadTasks(reqVO));
    }

    @GetMapping("/files")
    @Operation(summary = "分页查询上传文件")
    public CommonResult<PageResult<TriggerUploadFileDO>> listUploadFiles(@Valid TriggerUploadFilePageReqVO reqVO) {
        return success(triggerUploadService.listUploadFiles(reqVO));
    }

    @GetMapping("/vehicle")
    @Operation(summary = "分页查询车辆信息")
    public CommonResult<PageResult<TriggerVehicleHeartbeatDO>> listVehicleHeartbeats(@Valid TriggerVehicleHeartbeatPageReqVO reqVO) {
        return success(triggerKafkaUpstreamService.listVehicleHeartbeats(reqVO));
    }

    @GetMapping("/vehicle/stats")
    @Operation(summary = "查询车辆统计（总车辆/在线/离线/异常）")
    public CommonResult<TriggerVehicleStatsRespVO> getVehicleStats() {
        return success(triggerKafkaUpstreamService.getVehicleStats());
    }

    @GetMapping("/vehicle/online-detail/{vin}")
    @Operation(summary = "查询车辆在线详情（当前状态 + SLS 在离线切换记录）")
    public CommonResult<TriggerVehicleOnlineDetailRespVO> getVehicleOnlineDetail(
            @PathVariable String vin,
            @RequestParam(required = false) @DateTimeFormat(pattern = FORMAT_YEAR_MONTH_DAY_HOUR_MINUTE_SECOND) LocalDateTime startTime,
            @RequestParam(required = false) @DateTimeFormat(pattern = FORMAT_YEAR_MONTH_DAY_HOUR_MINUTE_SECOND) LocalDateTime endTime,
            @RequestParam(required = false) Integer limit) {
        return success(triggerKafkaUpstreamService.getVehicleOnlineDetail(vin, startTime, endTime, limit));
    }

    @GetMapping("/vehicle/vehicle-types")
    @Operation(summary = "查询全量车型")
    public CommonResult<List<String>> listVehicleTypes() {
        return success(triggerKafkaUpstreamService.listVehicleTypes());
    }


    @PostMapping("/tasks/refresh-token-by-events")
    @Operation(summary = "按事件维度批量重新上传（跟重新上传逻辑一致）")
    public CommonResult<List<TriggerUploadTaskDO>> refreshTokenByEvents(@Valid @RequestBody TriggerRefreshTokenByEventReqVO reqVO) {
        TriggerUploadTaskReqVO taskReqVO = new TriggerUploadTaskReqVO();
        taskReqVO.setUploadPriority(reqVO.getUploadPriority());
        taskReqVO.setUploadStrategy(reqVO.getUploadStrategy());
        taskReqVO.setStsMeta(reqVO.getStsMeta());
        return success(triggerUploadService.refreshTokensByEventIds(reqVO.getEventIds(), taskReqVO));
    }


}
