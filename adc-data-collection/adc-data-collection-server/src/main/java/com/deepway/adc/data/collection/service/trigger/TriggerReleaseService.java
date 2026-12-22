package com.deepway.adc.data.collection.service.trigger;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerConfigAckReqVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerConfigDeliveryPageReqVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerConfigReleasePageReqVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerFailurePauseThresholdVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerFormalReleaseReqVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerReleaseReqVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerReleaseRollbackReqVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerReleaseStageSummaryRespVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerRetryStrategyVO;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerConfigDeliveryDO;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerConfigDO;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerConfigReleaseDO;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerConfigVersionDO;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerVehicleHeartbeatDO;
import com.deepway.adc.data.collection.dal.postgresql.trigger.TriggerConfigMapper;
import com.deepway.adc.data.collection.dal.postgresql.trigger.TriggerConfigDeliveryMapper;
import com.deepway.adc.data.collection.dal.postgresql.trigger.TriggerConfigReleaseMapper;
import com.deepway.adc.data.collection.dal.postgresql.trigger.TriggerConfigVersionMapper;
import com.deepway.adc.data.collection.dal.postgresql.trigger.TriggerVehicleHeartbeatMapper;
import com.deepway.adc.data.collection.enums.trigger.TriggerConfigDeliveryStatus;
import com.deepway.adc.data.collection.enums.trigger.TriggerConfigReleasePhase;
import com.deepway.adc.data.collection.enums.trigger.TriggerConfigReleaseStatus;
import com.deepway.adc.data.collection.enums.trigger.TriggerConfigVersionStatus;
import com.deepway.adc.data.collection.enums.trigger.TriggerConstants;
import com.deepway.adc.data.collection.enums.trigger.TriggerRedisKeyConstants;
import com.deepway.adc.data.collection.enums.trigger.TriggerSoftwareVersionCompareOperator;
import com.deepway.adc.data.collection.enums.trigger.TriggerSoftwareVersion;
import com.deepway.adc.data.collection.enums.trigger.TriggerVehicleOnlineStatus;
import com.deepway.adc.framework.common.pojo.PageResult;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.CollectionUtils;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;

import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.compareSoftwareVersions;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.defaultInteger;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.defaultString;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.normalizeSoftwareVersion;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.now;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.toEpochMilli;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.toLocalDateTime;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.tryLock;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.unlock;
import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.invalidParamException;

/**
 * Trigger 发布域服务：灰度/正式两阶段发布、单车下发状态机（待下发→已发送待ACK→终态）、
 * ACK 处理、超时/重试/离线补发与批次状态汇总。
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class TriggerReleaseService {

    /**
     * 配置下发错误文案统一为「原因，动作」格式，集中定义便于检索与调整。
     * 注意：「车辆离线」关键词被补偿扫描（cleanupOlderOfflineSkippedDeliveries）用于识别离线跳过记录，不可移除。
     */
    private static final String OFFLINE_SKIP_REASON = "车辆离线，跳过下发，待上线后自动补发";

    /**
     * 人工结束批次时，当前阶段未下发记录的终态文案。
     */
    private static final String RELEASE_FINISHED_SKIP_REASON = "发布批次已人工结束，停止下发";

    /**
     * 车端 ACK 失败且未携带原因时的兜底文案。
     */
    private static final String ACK_FAIL_DEFAULT_REASON = "车端返回配置下发失败";

    /**
     * 同车存在更新下发记录时，旧离线超时记录的清理文案。
     */
    private static final String SUPERSEDED_SKIP_REASON = "已被新配置取代，不再下发";

    private final TriggerConfigVersionMapper triggerConfigVersionMapper;
    private final TriggerConfigReleaseMapper triggerConfigReleaseMapper;
    private final TriggerConfigDeliveryMapper triggerConfigDeliveryMapper;
    private final TriggerConfigMapper triggerConfigMapper;
    private final TriggerVehicleHeartbeatMapper triggerVehicleHeartbeatMapper;
    private final RedissonClient redissonClient;
    private final TriggerDownlinkPublisher downlinkPublisher;
    private final TriggerOperatorResolver operatorResolver;
    private final TriggerConfigService triggerConfigService;
    private final TriggerVehicleHeartbeatLogService heartbeatLogService;

    @Transactional(rollbackFor = Exception.class)
    public List<TriggerConfigDeliveryDO> grayReleaseConfigVersion(String configId, Integer version, TriggerReleaseReqVO reqVO) {
        TriggerConfigVersionDO configVersion = triggerConfigService.requireConfigVersion(configId, version);
        // 发布时快照配置主表当前最新的软件版本要求到批次，批次内各阶段下发共用，不随配置版本存储
        TriggerConfigDO config = triggerConfigService.findTriggerConfig(configId);
        TriggerSoftwareVersion releaseSoftwareVersion = config != null ? config.getSoftwareVersion() : null;
        String releaseMinSoftwareVersion = config != null ? config.getMinSoftwareVersion() : null;
        TriggerSoftwareVersionCompareOperator releaseSoftwareVersionCompareOperator = config != null
                ? defaultSoftwareVersionCompareOperator(config.getSoftwareVersionCompareOperator())
                : TriggerSoftwareVersionCompareOperator.GREATER_THAN;
        String operator = operatorResolver.currentOperatorName();
        String releaseBatch = defaultString(reqVO.getReleaseBatch(), defaultReleaseBatch(configId, version));
        if (findRelease(releaseBatch) != null) {
            throw invalidParamException("发布批次已存在: {}", releaseBatch);
        }
        LocalDateTime effectiveTime = reqVO.getEffectiveTime() == null ? null : toLocalDateTime(reqVO.getEffectiveTime());

        // 过滤 VIN 长度不为 17 的车辆，不下发
        List<String> vehicleIds = reqVO.getVehicleIds().stream()
                .filter(vin -> vin != null && vin.length() == TriggerConstants.VIN_STANDARD_LENGTH)
                .toList();
        if (vehicleIds.size() < reqVO.getVehicleIds().size()) {
            log.warn("grayReleaseConfigVersion,跳过VIN长度不为17的车辆,releaseBatch={},skipped={}",
                    releaseBatch, reqVO.getVehicleIds().size() - vehicleIds.size());
        }

        configVersion.setStatus(TriggerConfigVersionStatus.RELEASED);
        configVersion.setUpdater(operator);
        triggerConfigVersionMapper.updateById(configVersion);

        TriggerConfigReleaseDO release = TriggerConfigReleaseDO.builder()
                .releaseBatch(releaseBatch)
                .configId(configId)
                .version(version)
                .vehicleType(config.getVehicleType())
                .softwareVersion(releaseSoftwareVersion)
                .minSoftwareVersion(releaseMinSoftwareVersion)
                .softwareVersionCompareOperator(releaseSoftwareVersionCompareOperator)
                .releasePhase(TriggerConfigReleasePhase.GRAY)
                .totalVehicles(vehicleIds.size())
                .successCount(0)
                .failureCount(0)
                .grayFailurePauseThreshold(reqVO.getFailurePauseThreshold())
                .grayRetryStrategy(reqVO.getRetryStrategy())
                .grayEffectiveTime(effectiveTime)
                .grayTag(reqVO.getGrayTag())
                .status(TriggerConfigReleaseStatus.GRAY_RUNNING)
                .creator(operator)
                .updater(operator)
                .tenantId(TriggerConstants.DEFAULT_TENANT_ID)
                .deleted(false)
                .build();
        triggerConfigReleaseMapper.insert(release);

        prepareStageDeliveries(release, vehicleIds);
        advanceNextConfigDelivery(releaseBatch);
        log.info("grayReleaseConfigVersion,灰度发布配置版本,releaseBatch={},configId={},version={},vehicles={}",
                releaseBatch, configId, version, vehicleIds.size());
        return listStageDeliveries(releaseBatch, TriggerConfigReleasePhase.GRAY);
    }

    @Transactional(rollbackFor = Exception.class)
    public List<TriggerConfigDeliveryDO> formalReleaseConfigVersion(TriggerFormalReleaseReqVO reqVO) {
        String releaseBatch = reqVO.getReleaseBatch();
        TriggerConfigReleaseDO release = findRelease(releaseBatch);
        if (release == null) {
            throw invalidParamException("发布批次不存在: {}", releaseBatch);
        }
        if (releasePhaseOf(release) == TriggerConfigReleasePhase.FORMAL) {
            throw invalidParamException("发布批次已进入正式发布阶段: {}，当前状态: {}", releaseBatch, statusCode(release.getStatus()));
        }

        triggerConfigService.requireConfigVersion(release.getConfigId(), release.getVersion());
        String operator = operatorResolver.currentOperatorName();
        // 正式阶段的发布参数未显式传入时从灰度阶段复制一份，两个阶段各自留痕
        LocalDateTime effectiveTime = reqVO.getEffectiveTime() == null
                ? release.getGrayEffectiveTime() : toLocalDateTime(reqVO.getEffectiveTime());
        TriggerRetryStrategyVO retryStrategy = reqVO.getRetryStrategy() == null
                ? release.getGrayRetryStrategy() : reqVO.getRetryStrategy();
        TriggerFailurePauseThresholdVO pauseThreshold = reqVO.getFailurePauseThreshold() == null
                ? release.getGrayFailurePauseThreshold() : reqVO.getFailurePauseThreshold();

        // 同一批次推进到正式阶段：阶段统计归零，灰度阶段的发布参数原样保留
        // 按车型下发模式：解析心跳表该车型全部车辆，排除黑名单
        boolean vehicleTypeScope = TriggerConstants.DELIVERY_SCOPE_VEHICLE_TYPE.equals(reqVO.getDeliveryScope());
        List<String> vehicleIds;
        if (vehicleTypeScope) {
            vehicleIds = resolveVehicleIdsByType(release.getVehicleType(), reqVO.getExcludedVehicleIds());
            release.setDeliveryScope(TriggerConstants.DELIVERY_SCOPE_VEHICLE_TYPE);
            release.setExcludedVehicleIds(reqVO.getExcludedVehicleIds());
        } else {
            vehicleIds = CollectionUtils.isEmpty(reqVO.getVehicleIds()) ? Collections.emptyList() : reqVO.getVehicleIds();
        }
        // 过滤 VIN 长度不为 17 的车辆，不下发
        vehicleIds = vehicleIds.stream()
                .filter(vin -> vin != null && vin.length() == TriggerConstants.VIN_STANDARD_LENGTH)
                .toList();
        release.setReleasePhase(TriggerConfigReleasePhase.FORMAL);
        // 无下发车辆时不会产生下发记录，也没有 ACK 驱动流转，直接置为正式发布成功
        release.setStatus(vehicleIds.isEmpty()
                ? TriggerConfigReleaseStatus.FORMAL_SUCCESS : TriggerConfigReleaseStatus.FORMAL_RUNNING);
        release.setTotalVehicles(vehicleIds.size());
        release.setSuccessCount(0);
        release.setFailureCount(0);
        release.setFormalEffectiveTime(effectiveTime);
        release.setFormalRetryStrategy(retryStrategy);
        release.setFormalFailurePauseThreshold(pauseThreshold);
        release.setUpdater(operator);
        triggerConfigReleaseMapper.updateById(release);
        // updateById 忽略 null 字段，灰度阶段的暂停原因需显式清空
        clearReleasePausedReason(release.getId());

        if (!vehicleIds.isEmpty()) {
            prepareStageDeliveries(release, vehicleIds);
            advanceNextConfigDelivery(releaseBatch);
        }
        log.info("formalReleaseConfigVersion,正式发布配置版本,releaseBatch={},configId={},version={},scope={},vehicles={},status={}",
                releaseBatch, release.getConfigId(), release.getVersion(),
                vehicleTypeScope ? TriggerConstants.DELIVERY_SCOPE_VEHICLE_TYPE : "VEHICLE_IDS", vehicleIds.size(), statusCode(release.getStatus()));
        return listStageDeliveries(releaseBatch, TriggerConfigReleasePhase.FORMAL);
    }

    public PageResult<TriggerConfigReleaseDO> listConfigReleases(TriggerConfigReleasePageReqVO reqVO) {
        LambdaQueryWrapper<TriggerConfigReleaseDO> query = Wrappers.lambdaQuery();
        query.eq(StringUtils.hasText(reqVO.getReleaseBatch()), TriggerConfigReleaseDO::getReleaseBatch, reqVO.getReleaseBatch())
                .eq(StringUtils.hasText(reqVO.getConfigId()), TriggerConfigReleaseDO::getConfigId, reqVO.getConfigId())
                .eq(reqVO.getVersion() != null, TriggerConfigReleaseDO::getVersion, reqVO.getVersion())
                .eq(StringUtils.hasText(reqVO.getReleasePhase()), TriggerConfigReleaseDO::getReleasePhase, reqVO.getReleasePhase())
                .in(!CollectionUtils.isEmpty(reqVO.getStatus()), TriggerConfigReleaseDO::getStatus, reqVO.getStatus())
                .ge(reqVO.getCreateTimeStart() != null, TriggerConfigReleaseDO::getCreateTime, reqVO.getCreateTimeStart())
                .le(reqVO.getCreateTimeEnd() != null, TriggerConfigReleaseDO::getCreateTime, reqVO.getCreateTimeEnd())
                .ne(TriggerConfigReleaseDO::getDeleted, true)
                .orderByDesc(TriggerConfigReleaseDO::getCreateTime);
        Page<TriggerConfigReleaseDO> page = triggerConfigReleaseMapper.selectPage(
                new Page<>(reqVO.getPageNo(), reqVO.getPageSize()), query);
        return new PageResult<>(page.getRecords(), page.getTotal());
    }

    @Transactional(rollbackFor = Exception.class)
    public TriggerConfigReleaseDO pauseConfigRelease(String releaseBatch, String reason) {
        TriggerConfigReleaseDO release = findRelease(releaseBatch);
        if (release == null) {
            throw invalidParamException("发布批次不存在: {}", releaseBatch);
        }
        if (release.getStatus() != null && release.getStatus().isPaused()) {
            throw invalidParamException("发布批次已暂停: {}", releaseBatch);
        }
        if (!releaseRunning(release)) {
            throw invalidParamException("只有发布中的批次可以暂停，当前状态: {}", statusCode(release.getStatus()));
        }
        if (releasePhaseOf(release) == TriggerConfigReleasePhase.ROLLBACK) {
            throw invalidParamException("回滚阶段不支持暂停: {}", releaseBatch);
        }
        TriggerConfigReleasePhase phase = releasePhaseOf(release);
        release.setStatus(TriggerConfigReleaseStatus.paused(phase));
        release.setPausedReason(defaultString(reason, "人工暂停发布"));
        release.setUpdater(operatorResolver.currentOperatorName());
        triggerConfigReleaseMapper.updateById(release);
        refreshVehicleDeliveryStats(pauseInactiveDeliveries(releaseBatch, phase));
        return release;
    }

    /**
     * 回滚发布批次：单车回滚目标取回滚前阶段下发记录发布时快照的回滚配置
     * （发布时按该车当时的生效配置存储），对批次内车辆再下发一次配置，
     * 批次进入回滚阶段，状态随单车 ACK 流转为回滚成功/失败/超时。
     * 缺少回滚配置快照或快照版本不存在的车辆直接跳过。
     * 回滚为一次性下发：不重试、不支持暂停、配置立即生效。
     */
    @Transactional(rollbackFor = Exception.class)
    public List<TriggerConfigDeliveryDO> rollbackConfigRelease(String releaseBatch, TriggerReleaseRollbackReqVO reqVO) {
        TriggerConfigReleaseDO release = findRelease(releaseBatch);
        if (release == null) {
            throw invalidParamException("发布批次不存在: {}", releaseBatch);
        }
        if (releaseRunning(release)) {
            throw invalidParamException("发布批次仍在进行中，请先结束发布再回滚，当前状态: {}", statusCode(release.getStatus()));
        }
        TriggerConfigReleasePhase prePhase = releasePhaseOf(release);
        List<String> vehicleIds = reqVO != null && !CollectionUtils.isEmpty(reqVO.getVehicleIds())
                ? reqVO.getVehicleIds() : listStageVehicleIds(releaseBatch, prePhase);
        if (vehicleIds.isEmpty()) {
            throw invalidParamException("发布批次无可回滚车辆: {}", releaseBatch);
        }
        // 单车回滚目标取回滚前阶段下发记录发布时快照的回滚配置，缺少快照或版本不存在的车辆跳过
        Map<String, TriggerConfigDeliveryDO> preDeliveries = new LinkedHashMap<>();
        for (TriggerConfigDeliveryDO delivery : listStageDeliveries(releaseBatch, prePhase)) {
            preDeliveries.putIfAbsent(delivery.getVehicleId(), delivery);
        }
        Map<String, TriggerConfigDeliveryDO> rollbackTargets = new LinkedHashMap<>();
        List<String> rollbackVehicleIds = new ArrayList<>();
        for (String vehicleId : vehicleIds) {
            TriggerConfigDeliveryDO preDelivery = preDeliveries.get(vehicleId);
            if (preDelivery == null || !StringUtils.hasText(preDelivery.getRollbackConfigId())
                    || preDelivery.getRollbackVersion() == null) {
                log.warn("rollbackConfigRelease,车辆下发记录缺少回滚配置快照，跳过回滚,releaseBatch={},vehicleId={}", releaseBatch, vehicleId);
                continue;
            }
            if (triggerConfigService.findConfigVersion(preDelivery.getRollbackConfigId(), preDelivery.getRollbackVersion()) == null) {
                log.warn("rollbackConfigRelease,回滚配置快照版本不存在，跳过回滚,releaseBatch={},vehicleId={},configId={},version={}",
                        releaseBatch, vehicleId, preDelivery.getRollbackConfigId(), preDelivery.getRollbackVersion());
                continue;
            }
            rollbackTargets.put(vehicleId, preDelivery);
            rollbackVehicleIds.add(vehicleId);
        }
        if (rollbackVehicleIds.isEmpty()) {
            throw invalidParamException("发布批次无可回滚车辆（下发记录均缺少回滚配置快照）: {}", releaseBatch);
        }
        release.setReleasePhase(TriggerConfigReleasePhase.ROLLBACK);
        release.setStatus(TriggerConfigReleaseStatus.ROLLBACK_RUNNING);
        release.setTotalVehicles(rollbackVehicleIds.size());
        release.setSuccessCount(0);
        release.setFailureCount(0);
        release.setUpdater(operatorResolver.currentOperatorName());
        triggerConfigReleaseMapper.updateById(release);
        clearReleasePausedReason(release.getId());

        prepareStageDeliveries(release, rollbackVehicleIds, rollbackTargets);
        advanceNextConfigDelivery(releaseBatch);
        log.info("rollbackConfigRelease,回滚发布批次,releaseBatch={},prePhase={},vehicles={},status={}",
                releaseBatch, prePhase.getCode(), rollbackVehicleIds.size(), statusCode(release.getStatus()));
        return listStageDeliveries(releaseBatch, TriggerConfigReleasePhase.ROLLBACK);
    }

    /**
     * 查询发布批次回滚阶段的单车下发记录。
     */
    public List<TriggerConfigDeliveryDO> listRollbackDeliveries(String releaseBatch) {
        if (findRelease(releaseBatch) == null) {
            throw invalidParamException("发布批次不存在: {}", releaseBatch);
        }
        return listStageDeliveries(releaseBatch, TriggerConfigReleasePhase.ROLLBACK);
    }

    private List<String> listStageVehicleIds(String releaseBatch, TriggerConfigReleasePhase phase) {
        return listStageDeliveries(releaseBatch, phase).stream()
                .map(TriggerConfigDeliveryDO::getVehicleId)
                .filter(StringUtils::hasText)
                .distinct()
                .toList();
    }

    /**
     * 按车型下发：定时任务调用，取每个配置最新一次正式发布（未结束的）批次，
     * 为心跳表中新增的匹配车辆创建下发记录并启动推进。
     * <p>
     * 即使批次因部分车辆离线/版本不匹配进入 FAILED / TIMEOUT，仍持续纳管新车辆；
     * 纳管后批次切回 RUNNING，delivery 完成后再转对应终态，如此循环。
     */
    public void pickupNewVehiclesForTypeReleases() {
        // 每个 configId 只取最新的正式发布批次（MAX(id)）
        List<Object> latestIds = triggerConfigReleaseMapper.selectObjs(
                Wrappers.<TriggerConfigReleaseDO>query()
                        .select("max(id)")
                        .eq("delivery_scope", TriggerConstants.DELIVERY_SCOPE_VEHICLE_TYPE)
                        .eq("release_phase", TriggerConfigReleasePhase.FORMAL.getCode())
                        .ne("deleted", true)
                        .groupBy("config_id"));
        if (CollectionUtils.isEmpty(latestIds)) {
            return;
        }
        List<Long> ids = latestIds.stream().map(o -> ((Number) o).longValue()).toList();
        List<TriggerConfigReleaseDO> releases = triggerConfigReleaseMapper.selectList(
                Wrappers.<TriggerConfigReleaseDO>lambdaQuery()
                        .in(TriggerConfigReleaseDO::getId, ids)
                        .in(TriggerConfigReleaseDO::getStatus,
                                TriggerConfigReleaseStatus.FORMAL_RUNNING,
                                TriggerConfigReleaseStatus.FORMAL_SUCCESS,
                                TriggerConfigReleaseStatus.FORMAL_FAILED,
                                TriggerConfigReleaseStatus.FORMAL_TIMEOUT)
                        .ne(TriggerConfigReleaseDO::getDeleted, true));
        if (CollectionUtils.isEmpty(releases)) {
            return;
        }
        for (TriggerConfigReleaseDO release : releases) {
            try {
                pickupNewVehiclesForRelease(release);
            } catch (Exception e) {
                log.warn("pickupNewVehiclesForTypeReleases,纳管新车辆失败,releaseBatch={},Exception={}",
                        release.getReleaseBatch(), e.getMessage(), e);
            }
        }
    }

    private void pickupNewVehiclesForRelease(TriggerConfigReleaseDO release) {
        String vehicleType = release.getVehicleType();
        if (!StringUtils.hasText(vehicleType)) {
            return;
        }
        List<String> allVins = triggerVehicleHeartbeatMapper.selectList(Wrappers.<TriggerVehicleHeartbeatDO>lambdaQuery()
                        .select(TriggerVehicleHeartbeatDO::getVin)
                        .eq(TriggerVehicleHeartbeatDO::getVehicleType, vehicleType))
                .stream()
                .map(TriggerVehicleHeartbeatDO::getVin)
                .filter(StringUtils::hasText)
                .filter(vin -> vin.length() == TriggerConstants.VIN_STANDARD_LENGTH)
                .distinct()
                .toList();
        if (allVins.isEmpty()) {
            return;
        }
        Set<String> excluded = !CollectionUtils.isEmpty(release.getExcludedVehicleIds())
                ? new HashSet<>(release.getExcludedVehicleIds()) : Collections.emptySet();
        List<String> candidateVins = allVins.stream()
                .filter(vin -> !excluded.contains(vin))
                .toList();
        if (candidateVins.isEmpty()) {
            return;
        }
        Set<String> existingVins = listStageDeliveries(release.getReleaseBatch(), TriggerConfigReleasePhase.FORMAL)
                .stream()
                .map(TriggerConfigDeliveryDO::getVehicleId)
                .collect(Collectors.toSet());
        List<String> newVins = candidateVins.stream()
                .filter(vin -> !existingVins.contains(vin))
                .toList();
        if (newVins.isEmpty()) {
            return;
        }
        prepareStageDeliveries(release, newVins);
        release.setTotalVehicles(existingVins.size() + newVins.size());
        // 纳管新车后批次切回 RUNNING，advanceNextConfigDelivery 要求 releaseRunning=true
        release.setStatus(TriggerConfigReleaseStatus.FORMAL_RUNNING);
        release.setUpdater(operatorResolver.currentOperatorName());
        triggerConfigReleaseMapper.updateById(release);
        advanceNextConfigDelivery(release.getReleaseBatch());
        log.info("pickupNewVehiclesForRelease,纳管新车辆,releaseBatch={},vehicleType={},newVehicles={},totalVehicles={}",
                release.getReleaseBatch(), vehicleType, newVins.size(), release.getTotalVehicles());
    }

    private List<String> resolveVehicleIdsByType(String vehicleType, List<String> excludedVehicleIds) {
        if (!StringUtils.hasText(vehicleType)) {
            return Collections.emptyList();
        }
        List<String> allVins = triggerVehicleHeartbeatMapper.selectList(Wrappers.<TriggerVehicleHeartbeatDO>lambdaQuery()
                        .select(TriggerVehicleHeartbeatDO::getVin)
                        .eq(TriggerVehicleHeartbeatDO::getVehicleType, vehicleType))
                .stream()
                .map(TriggerVehicleHeartbeatDO::getVin)
                .filter(StringUtils::hasText)
                .filter(vin -> vin.length() == TriggerConstants.VIN_STANDARD_LENGTH)
                .distinct()
                .toList();
        if (!CollectionUtils.isEmpty(excludedVehicleIds)) {
            Set<String> excluded = new HashSet<>(excludedVehicleIds);
            allVins = allVins.stream().filter(vin -> !excluded.contains(vin)).toList();
        }
        return allVins;
    }

    /**
     * 人工结束发布批次：灰度/正式阶段均可点击，批次状态置为发布结束（跨阶段终态）。
     * 结束后推进/重试任务因 releaseRunning=false 自动停摆，当前阶段未下发的记录置为超时终态留痕。
     */
    @Transactional(rollbackFor = Exception.class)
    public TriggerConfigReleaseDO finishConfigRelease(String releaseBatch, String reason) {
        TriggerConfigReleaseDO release = findRelease(releaseBatch);
        if (release == null) {
            throw invalidParamException("发布批次不存在: {}", releaseBatch);
        }
        if (release.getStatus() == TriggerConfigReleaseStatus.FINISHED) {
            throw invalidParamException("发布批次已结束: {}", releaseBatch);
        }
        TriggerConfigReleasePhase phase = releasePhaseOf(release);
        TriggerConfigReleaseStatus preStatus = release.getStatus();
        release.setStatus(TriggerConfigReleaseStatus.FINISHED);
        release.setUpdater(operatorResolver.currentOperatorName());
        triggerConfigReleaseMapper.updateById(release);
        finishInactiveDeliveries(releaseBatch, phase);
        log.info("finishConfigRelease,人工结束发布批次,releaseBatch={},phase={},preStatus={},reason={},operator={}",
                releaseBatch, phase.getCode(), statusCode(preStatus),
                defaultString(reason, "人工结束发布"), release.getUpdater());
        return release;
    }

    /**
     * 结束批次时将当前阶段尚未开始下发的记录置为超时终态，已发出待 ACK 的记录保留原状。
     */
    private void finishInactiveDeliveries(String releaseBatch, TriggerConfigReleasePhase phase) {
        TriggerConfigDeliveryDO update = new TriggerConfigDeliveryDO();
        update.setDeliveryStatus(TriggerConfigDeliveryStatus.timeout(phase));
        update.setErrorReason(RELEASE_FINISHED_SKIP_REASON);
        update.setNextRetryAt(null);
        triggerConfigDeliveryMapper.update(update, Wrappers.<TriggerConfigDeliveryDO>lambdaUpdate()
                .eq(TriggerConfigDeliveryDO::getReleaseBatch, releaseBatch)
                .eq(TriggerConfigDeliveryDO::getReleasePhase, phase)
                .ne(TriggerConfigDeliveryDO::getDeleted, true)
                .in(TriggerConfigDeliveryDO::getDeliveryStatus,
                        TriggerConfigDeliveryStatus.pending(phase),
                        TriggerConfigDeliveryStatus.RETRY_PENDING));
    }

    public TriggerReleaseStageSummaryRespVO getReleaseStageSummary(String releaseBatch) {
        TriggerConfigReleaseDO release = findRelease(releaseBatch);
        if (release == null) {
            throw invalidParamException("发布批次不存在: {}", releaseBatch);
        }
        List<TriggerConfigDeliveryDO> deliveries = triggerConfigDeliveryMapper.selectList(
                Wrappers.<TriggerConfigDeliveryDO>lambdaQuery()
                        .eq(TriggerConfigDeliveryDO::getReleaseBatch, releaseBatch)
                        .ne(TriggerConfigDeliveryDO::getDeleted, true));
        return TriggerReleaseStageSummaryRespVO.builder()
                .releaseBatch(releaseBatch)
                .configId(release.getConfigId())
                .version(release.getVersion())
                .releasePhase(releasePhaseOf(release).getCode())
                .status(statusCode(release.getStatus()))
                .gray(buildStageSummary(deliveries, TriggerConfigReleasePhase.GRAY))
                .formal(buildStageSummary(deliveries, TriggerConfigReleasePhase.FORMAL))
                .build();
    }

    /**
     * 统计单个阶段的车辆下发状态计数：失败数含 ACK 超时，下发中含待下发、已发送待 ACK、待重试与重试中。
     */
    private TriggerReleaseStageSummaryRespVO.StageSummary buildStageSummary(
            List<TriggerConfigDeliveryDO> deliveries, TriggerConfigReleasePhase phase) {
        List<TriggerConfigDeliveryDO> stageDeliveries = deliveries.stream()
                .filter(delivery -> releasePhaseOf(delivery) == phase)
                .toList();
        int successCount = countInStatuses(stageDeliveries, TriggerConfigDeliveryStatus.success(phase));
        int failedCount = countInStatuses(stageDeliveries, TriggerConfigDeliveryStatus.failed(phase))
                + countInStatuses(stageDeliveries, TriggerConfigDeliveryStatus.timeout(phase));
        int runningCount = countInStatuses(stageDeliveries,
                TriggerConfigDeliveryStatus.pending(phase),
                TriggerConfigDeliveryStatus.running(phase),
                TriggerConfigDeliveryStatus.RETRY_PENDING,
                TriggerConfigDeliveryStatus.RETRYING);
        int pausedCount = countInStatuses(stageDeliveries, TriggerConfigDeliveryStatus.paused(phase));
        return TriggerReleaseStageSummaryRespVO.StageSummary.builder()
                .total(stageDeliveries.size())
                .successCount(successCount)
                .failedCount(failedCount)
                .runningCount(runningCount)
                .pausedCount(pausedCount)
                .build();
    }

    private int countInStatuses(List<TriggerConfigDeliveryDO> deliveries, TriggerConfigDeliveryStatus... statuses) {
        Set<TriggerConfigDeliveryStatus> statusSet = Set.of(statuses);
        return (int) deliveries.stream()
                .filter(delivery -> statusSet.contains(delivery.getDeliveryStatus()))
                .count();
    }

    public List<TriggerConfigDeliveryDO> listConfigDeliveries(String configId, String vehicleId, String vehicleType, String deliveryStatus,
                                                              LocalDateTime sentAtStart, LocalDateTime sentAtEnd) {
        LambdaQueryWrapper<TriggerConfigDeliveryDO> query = Wrappers.lambdaQuery();
        query.eq(StringUtils.hasText(configId), TriggerConfigDeliveryDO::getConfigId, configId)
                .eq(StringUtils.hasText(vehicleId), TriggerConfigDeliveryDO::getVehicleId, vehicleId)
                .eq(StringUtils.hasText(vehicleType), TriggerConfigDeliveryDO::getVehicleType, vehicleType)
                .eq(StringUtils.hasText(deliveryStatus), TriggerConfigDeliveryDO::getDeliveryStatus, deliveryStatus)
                .ge(sentAtStart != null, TriggerConfigDeliveryDO::getSentAt, sentAtStart)
                .le(sentAtEnd != null, TriggerConfigDeliveryDO::getSentAt, sentAtEnd)
                .ne(TriggerConfigDeliveryDO::getDeleted, true)
                .orderByDesc(TriggerConfigDeliveryDO::getUpdateTime);
        return triggerConfigDeliveryMapper.selectList(query);
    }

    public PageResult<TriggerConfigDeliveryDO> listConfigDeliveries(TriggerConfigDeliveryPageReqVO reqVO) {
        LambdaQueryWrapper<TriggerConfigDeliveryDO> query = Wrappers.lambdaQuery();
        query.eq(StringUtils.hasText(reqVO.getReleaseBatch()), TriggerConfigDeliveryDO::getReleaseBatch, reqVO.getReleaseBatch())
                .eq(StringUtils.hasText(reqVO.getConfigId()), TriggerConfigDeliveryDO::getConfigId, reqVO.getConfigId())
                .eq(reqVO.getVersion() != null, TriggerConfigDeliveryDO::getVersion, reqVO.getVersion())
                .eq(StringUtils.hasText(reqVO.getVehicleId()), TriggerConfigDeliveryDO::getVehicleId, reqVO.getVehicleId())
                .eq(StringUtils.hasText(reqVO.getVehicleType()), TriggerConfigDeliveryDO::getVehicleType, reqVO.getVehicleType())
                .eq(StringUtils.hasText(reqVO.getReleasePhase()), TriggerConfigDeliveryDO::getReleasePhase, reqVO.getReleasePhase())
                .in(!CollectionUtils.isEmpty(reqVO.getDeliveryStatus()), TriggerConfigDeliveryDO::getDeliveryStatus, reqVO.getDeliveryStatus())
                .ge(reqVO.getSentAtStart() != null, TriggerConfigDeliveryDO::getSentAt, reqVO.getSentAtStart())
                .le(reqVO.getSentAtEnd() != null, TriggerConfigDeliveryDO::getSentAt, reqVO.getSentAtEnd())
                .ne(TriggerConfigDeliveryDO::getDeleted, true)
                .orderByAsc(TriggerConfigDeliveryDO::getId);
        Page<TriggerConfigDeliveryDO> page = triggerConfigDeliveryMapper.selectPage(
                new Page<>(reqVO.getPageNo(), reqVO.getPageSize()), query);
        return new PageResult<>(page.getRecords(), page.getTotal());
    }

    public TriggerConfigDeliveryDO ackConfig(TriggerConfigAckReqVO reqVO) {
        TriggerConfigDeliveryDO delivery = triggerConfigDeliveryMapper.selectOne(Wrappers.<TriggerConfigDeliveryDO>lambdaQuery()
                .eq(TriggerConfigDeliveryDO::getDeliveryId, reqVO.getDeliveryId())
                .ne(TriggerConfigDeliveryDO::getDeleted, true));

        delivery.setAckStatus(reqVO.getStatus());
        delivery.setActiveVersion(reqVO.getActiveVersion());
        delivery.setEngineVersion(reqVO.getEngineVersion());
        delivery.setErrorReason(reqVO.getErrorReason());
        delivery.setAckAt(now());
        if (TriggerConstants.ACK_SUCCESS.equals(reqVO.getStatus())) {
            delivery.setDeliveryStatus(TriggerConfigDeliveryStatus.success(releasePhaseOf(delivery)));
            delivery.setNextRetryAt(null);
        } else {
            markDeliveryRetryOrFinal(delivery, TriggerConfigDeliveryStatus.failed(releasePhaseOf(delivery)),
                    defaultString(reqVO.getErrorReason(), ACK_FAIL_DEFAULT_REASON));
        }
        triggerConfigDeliveryMapper.updateById(delivery);
        refreshReleaseStatus(delivery);
        advanceNextConfigDelivery(delivery.getReleaseBatch());
        refreshVehicleDeliveryStats(List.of(delivery.getVehicleId()));
        log.info("ackConfig,更新配置下发 ACK,deliveryId={},configId={},version={},vehicleId={},status={},activeVersion={},engineVersion={}",
                delivery.getDeliveryId(), delivery.getConfigId(), delivery.getVersion(), delivery.getVehicleId(),
                reqVO.getStatus(), reqVO.getActiveVersion(), reqVO.getEngineVersion());
        return delivery;
    }

    public int markConfigDeliveryTimeouts(LocalDateTime timeoutBefore) {
        List<TriggerConfigDeliveryDO> deliveries = triggerConfigDeliveryMapper.selectList(Wrappers.<TriggerConfigDeliveryDO>lambdaQuery()
                .in(TriggerConfigDeliveryDO::getDeliveryStatus, TriggerConfigDeliveryStatus.IN_FLIGHT_STATUSES)
                .ne(TriggerConfigDeliveryDO::getDeleted, true)
                .isNull(TriggerConfigDeliveryDO::getAckAt)
                .lt(TriggerConfigDeliveryDO::getSentAt, timeoutBefore));
        int count = 0;
        for (TriggerConfigDeliveryDO delivery : deliveries) {
            markDeliveryRetryOrFinal(delivery, TriggerConfigDeliveryStatus.timeout(releasePhaseOf(delivery)), finalTimeoutReason(delivery));
            triggerConfigDeliveryMapper.updateById(delivery);
            refreshReleaseStatus(delivery);
            advanceNextConfigDelivery(delivery.getReleaseBatch());
            count++;
        }
        refreshVehicleDeliveryStats(deliveries.stream().map(TriggerConfigDeliveryDO::getVehicleId).toList());
        return count;
    }

    public int retryConfigDeliveries() {
        LocalDateTime now = now();
        List<TriggerConfigDeliveryDO> deliveries = triggerConfigDeliveryMapper.selectList(Wrappers.<TriggerConfigDeliveryDO>lambdaQuery()
                .eq(TriggerConfigDeliveryDO::getDeliveryStatus, TriggerConfigDeliveryStatus.RETRY_PENDING)
                .ne(TriggerConfigDeliveryDO::getDeleted, true)
                .le(TriggerConfigDeliveryDO::getNextRetryAt, now)
                .last("limit 100"));
        int count = 0;
        for (TriggerConfigDeliveryDO delivery : deliveries) {
            TriggerConfigReleaseDO release = findRelease(delivery.getReleaseBatch());
            // 批次已结束、已推进到下一阶段或重试次数用尽的记录不再重试
            if (release == null || !releaseRunning(release)
                    || releasePhaseOf(delivery) != releasePhaseOf(release) || retryExhausted(delivery)) {
                continue;
            }
            TriggerConfigVersionDO configVersion = triggerConfigService.requireConfigVersion(delivery.getConfigId(), delivery.getVersion());
            delivery.setRetryCount(defaultInteger(delivery.getRetryCount(), 0) + 1);
            delivery.setMessageId(UUID.randomUUID().toString());
            delivery.setDeliveryStatus(TriggerConfigDeliveryStatus.RETRYING);
            delivery.setSentAt(now);
            delivery.setAckAt(null);
            delivery.setErrorReason(null);
            delivery.setNextRetryAt(null);
            triggerConfigDeliveryMapper.updateById(delivery);
            publishConfigPush(configVersion, delivery, release.getReleaseBatch(), release.getGrayTag(),
                    toEpochMilli(effectiveTimeOf(release)));
            count++;
        }
        refreshVehicleDeliveryStats(deliveries.stream().map(TriggerConfigDeliveryDO::getVehicleId).toList());
        return count;
    }


    /**
     * 必达：查询每辆车最新的 delivery，对超时且在线的车辆持续重试直到配置应用成功。
     * 同时清理同车更早的离线超时记录（标记为"已被新配置取代"），防止这些记录一直停留在 TIMEOUT 状态。
     */
    public int guaranteeUnsuccessfulDeliveries() {
        // 1. 子查询取每辆车最新 delivery id（MAX(id) GROUP BY vehicle_id）
        List<Object> latestIds = triggerConfigDeliveryMapper.selectObjs(
                Wrappers.<TriggerConfigDeliveryDO>query()
                        .select("max(id) as id")
                        .ne("deleted", true)
                        .groupBy("vehicle_id"));
        if (latestIds.isEmpty()) {
            return 0;
        }
        List<Long> ids = latestIds.stream().map(o -> ((Number) o).longValue()).toList();

        // 2. 查这些最新记录中状态为 TIMEOUT 的（失败的不重试）
        List<TriggerConfigDeliveryDO> deliveries = triggerConfigDeliveryMapper.selectList(
                Wrappers.<TriggerConfigDeliveryDO>lambdaQuery()
                        .in(TriggerConfigDeliveryDO::getId, ids)
                        .in(TriggerConfigDeliveryDO::getDeliveryStatus, TriggerConfigDeliveryStatus.TIMEOUT_STATUSES));
        if (deliveries.isEmpty()) {
            return 0;
        }

        // 3. 批量查询在线心跳，减少 IO；再逐辆检查软件版本并重发
        Set<String> vehicleIds = deliveries.stream()
                .map(TriggerConfigDeliveryDO::getVehicleId)
                .filter(StringUtils::hasText)
                .collect(Collectors.toSet());
        Map<String, TriggerVehicleHeartbeatDO> heartbeatMap = resolveDeliveryHeartbeatMap(vehicleIds);

        int count = 0;
        Set<String> processedVehicleIds = new HashSet<>();
        for (TriggerConfigDeliveryDO delivery : deliveries) {
            processedVehicleIds.add(delivery.getVehicleId());
            TriggerVehicleHeartbeatDO heartbeat = heartbeatMap.get(delivery.getVehicleId());
            if (heartbeat == null || heartbeat.getOnlineStatus() != TriggerVehicleOnlineStatus.ONLINE) {
                continue;
            }
            // 检查软件版本是否匹配
            if (!isSoftwareVersionMatch(delivery, heartbeat)) {
                log.info("guaranteeUnsuccessfulDeliveries,车辆软件版本不匹配跳过必达下发,vehicleId={},deliveryId={},configSoftwareVersion={},vehicleSoftwareVersions={}",
                        delivery.getVehicleId(), delivery.getDeliveryId(), delivery.getSoftwareVersion(), heartbeat.getSoftwareVersions());
                continue;
            }
            if (doGuaranteeSend(delivery)) {
                count++;
            }
        }

        // 4. 清理同车更早的离线超时记录（标记为"已被新配置取代"）
        cleanupOlderOfflineSkippedDeliveries(ids, processedVehicleIds);

        refreshVehicleDeliveryStats(deliveries.stream().map(TriggerConfigDeliveryDO::getVehicleId).toList());
        return count;
    }

    /**
     * 清理同车更早的离线超时记录：将 errorReason 包含"车辆离线"且 id 不在最新记录中的 TIMEOUT 记录标记为"已被新配置取代"。
     */
    private void cleanupOlderOfflineSkippedDeliveries(List<Long> latestIds, Set<String> processedVehicleIds) {
        if (processedVehicleIds.isEmpty()) {
            return;
        }
        // 查询这些车辆的离线超时旧记录（id 不在 latestIds 中）
        List<TriggerConfigDeliveryDO> olderOfflineDeliveries = triggerConfigDeliveryMapper.selectList(
                Wrappers.<TriggerConfigDeliveryDO>lambdaQuery()
                        .in(TriggerConfigDeliveryDO::getVehicleId, processedVehicleIds)
                        .notIn(TriggerConfigDeliveryDO::getId, latestIds)
                        .in(TriggerConfigDeliveryDO::getDeliveryStatus, TriggerConfigDeliveryStatus.TIMEOUT_STATUSES)
                        .like(TriggerConfigDeliveryDO::getErrorReason, "车辆离线")
                        .ne(TriggerConfigDeliveryDO::getDeleted, true)
                        .ge(TriggerConfigDeliveryDO::getCreateTime, LocalDateTime.now().minusDays(7))
                        .last("limit 200"));
        for (TriggerConfigDeliveryDO delivery : olderOfflineDeliveries) {
            triggerConfigDeliveryMapper.update(null, Wrappers.<TriggerConfigDeliveryDO>lambdaUpdate()
                    .set(TriggerConfigDeliveryDO::getErrorReason, SUPERSEDED_SKIP_REASON)
                    .eq(TriggerConfigDeliveryDO::getId, delivery.getId())
                    .in(TriggerConfigDeliveryDO::getDeliveryStatus, TriggerConfigDeliveryStatus.TIMEOUT_STATUSES));
        }
    }

    /**
     * 必达下发单条：不检查批次状态，直接重新发送配置。
     * 已超时的单车记录保持超时终态，避免批次已结束时单车状态回退为发布中。
     */
    private boolean doGuaranteeSend(TriggerConfigDeliveryDO delivery) {
        try {
            TriggerConfigVersionDO configVersion = triggerConfigService.requireConfigVersion(delivery.getConfigId(), delivery.getVersion());

            delivery.setRetryCount(0);
            delivery.setMessageId(UUID.randomUUID().toString());
            delivery.setSentAt(now());
            delivery.setAckAt(null);
            delivery.setNextRetryAt(null);
            triggerConfigDeliveryMapper.updateById(delivery);

            TriggerConfigReleaseDO release = findRelease(delivery.getReleaseBatch());
            String grayTag = release != null ? release.getGrayTag() : null;
            Long effectiveTime = release != null ? toEpochMilli(effectiveTimeOf(release)) : null;
            publishConfigPush(configVersion, delivery, delivery.getReleaseBatch(), grayTag, effectiveTime);

            log.info("doGuaranteeSend,必达下发配置,vehicleId={},deliveryId={},releaseBatch={},configId={},version={}",
                    delivery.getVehicleId(), delivery.getDeliveryId(),
                    delivery.getReleaseBatch(), delivery.getConfigId(), delivery.getVersion());
            return true;
        } catch (Exception e) {
            log.warn("doGuaranteeSend,必达下发失败,deliveryId={},Exception={}",
                    delivery.getDeliveryId(), e.getMessage(), e);
            return false;
        }
    }


    /**
     * 按阶段准备单车下发记录：同批次同阶段同车复用原记录并重置为待下发，
     * 灰度阶段的记录不会被正式阶段覆盖，两个阶段各自保留完整下发结果。
     * <p>
     * 重试策略、生效时间按批次当前阶段取值并快照到每条记录；
     * 灰度/正式阶段同时把该车当时的生效配置快照为回滚配置，供后续回滚取用；
     * 回滚阶段的下发目标取回滚前阶段记录上的回滚配置快照（rollbackTargets），
     * 调用方保证传入的均为可回滚车辆。
     */
    private void prepareStageDeliveries(TriggerConfigReleaseDO release, List<String> vehicleIds) {
        prepareStageDeliveries(release, vehicleIds, null);
    }

    private void prepareStageDeliveries(TriggerConfigReleaseDO release, List<String> vehicleIds,
                                        Map<String, TriggerConfigDeliveryDO> rollbackTargets) {
        TriggerConfigReleasePhase phase = releasePhaseOf(release);
        boolean rollbackPhase = phase == TriggerConfigReleasePhase.ROLLBACK;
        TriggerRetryStrategyVO retryStrategy = retryStrategyOf(release);
        LocalDateTime effectiveTime = effectiveTimeOf(release);
        String releaseBatch = release.getReleaseBatch();
        // 软件版本要求取批次创建时（灰度发布）快照的配置主表值，同一批次灰度/正式/回滚各阶段保持一致；
        // 历史批次可能未快照（字段为空），isSoftwareVersionMatch 对空值直接放行
        TriggerSoftwareVersion configSoftwareVersion = release.getSoftwareVersion();
        String configMinSoftwareVersion = release.getMinSoftwareVersion();
        TriggerSoftwareVersionCompareOperator configSoftwareVersionCompareOperator =
                defaultSoftwareVersionCompareOperator(release.getSoftwareVersionCompareOperator());
        // 防御性过滤：调用方应已过滤，此处兜底防止回滚等路径传入无效 VIN
        List<String> validVehicleIds = vehicleIds.stream()
                .filter(vin -> vin != null && vin.length() == TriggerConstants.VIN_STANDARD_LENGTH)
                .toList();
        Map<String, TriggerVehicleHeartbeatDO> heartbeatMap = resolveDeliveryHeartbeatMap(validVehicleIds);
        for (String vehicleId : validVehicleIds) {
            TriggerVehicleHeartbeatDO heartbeat = heartbeatMap.get(vehicleId);
            String vehicleType = heartbeat == null ? null : heartbeat.getVehicleType();
            String configId;
            Integer version;
            String rollbackConfigId;
            Integer rollbackVersion;
            if (rollbackPhase) {
                TriggerConfigDeliveryDO target = rollbackTargets.get(vehicleId);
                configId = target.getRollbackConfigId();
                version = target.getRollbackVersion();
                // 回滚记录的回滚配置即本次下发目标，支持再次回滚时取用
                rollbackConfigId = configId;
                rollbackVersion = version;
            } else {
                configId = release.getConfigId();
                version = release.getVersion();
                // 发布时快照该车当时的生效配置，作为回滚目标
                rollbackConfigId = heartbeat == null ? null : heartbeat.getActiveConfigId();
                rollbackVersion = heartbeat == null ? null : heartbeat.getActiveConfigVersion();
            }
            TriggerConfigDeliveryDO delivery = findDelivery(releaseBatch, phase, vehicleId);
            if (delivery == null) {
                delivery = TriggerConfigDeliveryDO.builder()
                        .deliveryId("%s-%s-%s".formatted(releaseBatch, phase.getCode(), vehicleId))
                        .releaseBatch(releaseBatch)
                        .releasePhase(phase)
                        .configId(configId)
                        .version(version)
                        .vehicleId(vehicleId)
                        .vehicleType(vehicleType)
                        .softwareVersion(configSoftwareVersion)
                        .minSoftwareVersion(configMinSoftwareVersion)
                        .softwareVersionCompareOperator(configSoftwareVersionCompareOperator)
                        .effectiveSoftwareVersion(heartbeat != null ? heartbeat.getSoftwareVersions() : null)
                        .retryCount(0)
                        .retryStrategyJson(retryStrategy)
                        .effectiveTime(effectiveTime)
                        .deliveryStatus(TriggerConfigDeliveryStatus.pending(phase))
                        .deleted(false)
                        .build();
            }
            if (StringUtils.hasText(vehicleType)) {
                delivery.setVehicleType(vehicleType);
            }
            delivery.setReleasePhase(phase);
            delivery.setConfigId(configId);
            delivery.setVersion(version);
            delivery.setSoftwareVersion(configSoftwareVersion);
            delivery.setMinSoftwareVersion(configMinSoftwareVersion);
            delivery.setSoftwareVersionCompareOperator(configSoftwareVersionCompareOperator);
            delivery.setRollbackConfigId(rollbackConfigId);
            delivery.setRollbackVersion(rollbackVersion);
            delivery.setEffectiveTime(effectiveTime);
            delivery.setEffectiveSoftwareVersion(heartbeat != null ? heartbeat.getSoftwareVersions() : null);
            delivery.setDeliveryStatus(TriggerConfigDeliveryStatus.pending(phase));
            delivery.setRetryCount(0);
            delivery.setRetryStrategyJson(retryStrategy);
            delivery.setMessageId(null);
            delivery.setSentAt(null);
            delivery.setAckAt(null);
            delivery.setErrorReason(null);
            delivery.setNextRetryAt(null);
            if (delivery.getId() == null) {
                triggerConfigDeliveryMapper.insert(delivery);
            } else {
                triggerConfigDeliveryMapper.updateById(delivery);
            }
        }
        refreshVehicleDeliveryStats(validVehicleIds);
    }

    private List<TriggerConfigDeliveryDO> listStageDeliveries(String releaseBatch, TriggerConfigReleasePhase phase) {
        return triggerConfigDeliveryMapper.selectList(Wrappers.<TriggerConfigDeliveryDO>lambdaQuery()
                .eq(TriggerConfigDeliveryDO::getReleaseBatch, releaseBatch)
                .eq(TriggerConfigDeliveryDO::getReleasePhase, phase)
                .ne(TriggerConfigDeliveryDO::getDeleted, true)
                .orderByAsc(TriggerConfigDeliveryDO::getId));
    }

    private void clearReleasePausedReason(Long releaseId) {
        triggerConfigReleaseMapper.update(null, Wrappers.<TriggerConfigReleaseDO>lambdaUpdate()
                .set(TriggerConfigReleaseDO::getPausedReason, null)
                .eq(TriggerConfigReleaseDO::getId, releaseId));
    }

    private void publishConfigPush(TriggerConfigVersionDO configVersion,
                                   TriggerConfigDeliveryDO delivery,
                                   String releaseBatch,
                                   String grayTag,
                                   Long effectiveTime) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("delivery_id", delivery.getDeliveryId());
        body.put("release_batch", releaseBatch);
        body.put("config_id", configVersion.getConfigId());
        body.put("version", String.valueOf(configVersion.getVersion()));
        body.put("checksum", configVersion.getChecksum());
        body.put("gray_tag", grayTag);
        // full_config 下发与 checksum 计算共用同一序列化字符串，车端可直接用该字符串验签
        body.put("full_config", triggerConfigService.writeConfigJson(configVersion.getConfigJson()));
        body.put("download_url", "");
        body.put("effective_time", effectiveTime);
        // 随下发携带的回滚配置取该记录发布时快照的回滚配置，发布失败时车端可据此回退
        Integer rollbackVersion = delivery.getRollbackVersion();
        body.put("rollback_config_id", delivery.getRollbackConfigId());
        body.put("rollback_version", rollbackVersion == null ? null : String.valueOf(rollbackVersion));
        downlinkPublisher.publishDownlink(delivery.getVehicleId(), "config/push", body);
    }

    /**
     * 批次阶段兜底为灰度，兼容改造前没有阶段字段的历史批次。
     */
    private TriggerConfigReleasePhase releasePhaseOf(TriggerConfigReleaseDO release) {
        return release.getReleasePhase() == null ? TriggerConfigReleasePhase.GRAY : release.getReleasePhase();
    }

    private TriggerConfigReleasePhase releasePhaseOf(TriggerConfigDeliveryDO delivery) {
        return delivery.getReleasePhase() == null ? TriggerConfigReleasePhase.GRAY : delivery.getReleasePhase();
    }

    private boolean releaseRunning(TriggerConfigReleaseDO release) {
        return release.getStatus() != null && release.getStatus().isRunning();
    }

    /**
     * 取批次当前阶段生效的失败暂停阈值，灰度、正式各自独立配置；回滚为一次性下发，不自动暂停。
     */
    private TriggerFailurePauseThresholdVO pauseThresholdOf(TriggerConfigReleaseDO release) {
        if (releasePhaseOf(release) == TriggerConfigReleasePhase.ROLLBACK) {
            return null;
        }
        return releasePhaseOf(release) == TriggerConfigReleasePhase.FORMAL
                ? release.getFormalFailurePauseThreshold() : release.getGrayFailurePauseThreshold();
    }

    /**
     * 取批次当前阶段生效的单车重试策略；回滚为一次性下发，不重试。
     */
    private TriggerRetryStrategyVO retryStrategyOf(TriggerConfigReleaseDO release) {
        if (releasePhaseOf(release) == TriggerConfigReleasePhase.ROLLBACK) {
            return null;
        }
        return releasePhaseOf(release) == TriggerConfigReleasePhase.FORMAL
                ? release.getFormalRetryStrategy() : release.getGrayRetryStrategy();
    }

    /**
     * 取批次当前阶段生效的配置生效时间；回滚立即生效。
     */
    private LocalDateTime effectiveTimeOf(TriggerConfigReleaseDO release) {
        if (releasePhaseOf(release) == TriggerConfigReleasePhase.ROLLBACK) {
            return null;
        }
        return releasePhaseOf(release) == TriggerConfigReleasePhase.FORMAL
                ? release.getFormalEffectiveTime() : release.getGrayEffectiveTime();
    }

    private String statusCode(TriggerConfigReleaseStatus status) {
        return status == null ? null : status.getCode();
    }

    private String defaultReleaseBatch(String configId, Integer version) {
        return "%s-v%s-%s".formatted(configId, version, DateTimeFormatter.ofPattern("yyyyMMddHHmmss").format(now()));
    }

    /**
     * 查询批次内指定阶段、指定车辆的下发记录，同一车辆在灰度、正式两个阶段各自一条记录。
     */
    private TriggerConfigDeliveryDO findDelivery(String releaseBatch, TriggerConfigReleasePhase phase, String vehicleId) {
        return triggerConfigDeliveryMapper.selectOne(Wrappers.<TriggerConfigDeliveryDO>lambdaQuery()
                .eq(TriggerConfigDeliveryDO::getReleaseBatch, releaseBatch)
                .eq(TriggerConfigDeliveryDO::getReleasePhase, phase)
                .eq(TriggerConfigDeliveryDO::getVehicleId, vehicleId)
                .ne(TriggerConfigDeliveryDO::getDeleted, true)
                .last("limit 1"));
    }

    private Map<String, TriggerVehicleHeartbeatDO> resolveDeliveryHeartbeatMap(java.util.Collection<String> vehicleIds) {
        if (CollectionUtils.isEmpty(vehicleIds)) {
            return Collections.emptyMap();
        }
        Set<String> keys = new HashSet<>();
        for (String vehicleId : vehicleIds) {
            if (StringUtils.hasText(vehicleId)) {
                keys.add(vehicleId);
            }
        }
        if (keys.isEmpty()) {
            return Collections.emptyMap();
        }
        List<TriggerVehicleHeartbeatDO> heartbeats = triggerVehicleHeartbeatMapper.selectList(Wrappers.<TriggerVehicleHeartbeatDO>lambdaQuery()
                .and(wrapper -> wrapper.in(TriggerVehicleHeartbeatDO::getVin, keys)
                        .or()
                        .in(TriggerVehicleHeartbeatDO::getVehicleType, keys)));
        Map<String, TriggerVehicleHeartbeatDO> result = new HashMap<>();
        for (TriggerVehicleHeartbeatDO heartbeat : heartbeats) {
            if (StringUtils.hasText(heartbeat.getVin()) && keys.contains(heartbeat.getVin())) {
                result.putIfAbsent(heartbeat.getVin(), heartbeat);
            }
            if (StringUtils.hasText(heartbeat.getVehicleType()) && keys.contains(heartbeat.getVehicleType())) {
                result.putIfAbsent(heartbeat.getVehicleType(), heartbeat);
            }
        }
        return result;
    }

    /**
     * 下发前检查车辆在线状态：无心跳记录或心跳非 ONLINE 均视为离线。
     */
    private TriggerVehicleHeartbeatDO resolveOnlineDeliveryVehicleHeartbeat(String vehicleId) {
        if (!StringUtils.hasText(vehicleId)) {
            return null;
        }
        TriggerVehicleHeartbeatDO heartbeat = resolveDeliveryHeartbeatMap(List.of(vehicleId)).get(vehicleId);
        return heartbeat != null && heartbeat.getOnlineStatus() == TriggerVehicleOnlineStatus.ONLINE ? heartbeat : null;
    }

    /**
     * 判断车辆的软件版本是否匹配配置的适用版本。
     */
    private boolean isSoftwareVersionMatch(TriggerConfigDeliveryDO delivery, TriggerVehicleHeartbeatDO heartbeat) {
        // 0. 历史配置可能未设置 softwareVersion/minSoftwareVersion：均未设置时不做任何校验，直接放行
        TriggerSoftwareVersion configVersion = delivery.getSoftwareVersion();
        String minVersion = delivery.getMinSoftwareVersion();
        if (configVersion == null && !StringUtils.hasText(minVersion)) {
            return true;
        }
        Map<String, Object> vehicleVersions = heartbeat.getSoftwareVersions();
        if (vehicleVersions == null || vehicleVersions.isEmpty()) {
            return false;
        }
        // 1. 检查软件版本类型是否匹配（RD 看 RD 后缀，STABLE 看 STABLE 后缀，RD_AND_STABLE 两个都看）
        if (configVersion != null && !configVersion.matches(vehicleVersions)) {
            return false;
        }
        // 2. 检查软件版本比较目标
        if (!StringUtils.hasText(minVersion)) {
            return true;
        }
        // 3. 按配置比较符比较同类型车辆版本
        TriggerSoftwareVersionCompareOperator compareOperator = defaultSoftwareVersionCompareOperator(
                delivery.getSoftwareVersionCompareOperator());
        String minVersionNormalized = normalizeSoftwareVersion(minVersion);
        for (Object value : vehicleVersions.values()) {
            if (value == null) {
                continue;
            }
            String vehicleVersion = value.toString();
            if (configVersion != null && !configVersion.matches(vehicleVersion)) {
                continue;
            }
            String vehicleVersionNormalized = normalizeSoftwareVersion(vehicleVersion);
            if (compareOperator.matches(compareSoftwareVersions(vehicleVersionNormalized, minVersionNormalized))) {
                return true;
            }
        }
        return false;
    }

    private TriggerConfigReleaseDO findRelease(String releaseBatch) {
        if (!StringUtils.hasText(releaseBatch)) {
            return null;
        }
        return triggerConfigReleaseMapper.selectOne(Wrappers.<TriggerConfigReleaseDO>lambdaQuery()
                .eq(TriggerConfigReleaseDO::getReleaseBatch, releaseBatch)
                .ne(TriggerConfigReleaseDO::getDeleted, true)
                .last("limit 1"));
    }

    /**
     * 根据当前阶段的单车下发结果刷新批次计数与状态，统计只看本阶段的记录。
     * <p>
     * 计数始终实时刷新（即使批次已到终态，必达机制仍可能让车辆后续成功）；
     * 状态流转只在批次处于 running 时执行，终态不再变更。
     */
    private void refreshReleaseStatus(TriggerConfigDeliveryDO delivery) {
        TriggerConfigReleaseDO release = findRelease(delivery.getReleaseBatch());
        if (release == null) {
            return;
        }
        TriggerConfigReleasePhase phase = releasePhaseOf(release);
        Long successCount = countStageDeliveries(release.getReleaseBatch(), phase, TriggerConfigDeliveryStatus.success(phase));
        Long failedCount = countStageDeliveries(release.getReleaseBatch(), phase, TriggerConfigDeliveryStatus.failed(phase));
        Long timeoutCount = countStageDeliveries(release.getReleaseBatch(), phase, TriggerConfigDeliveryStatus.timeout(phase));
        release.setSuccessCount(successCount.intValue());
        release.setFailureCount(failedCount.intValue() + timeoutCount.intValue());
        // 状态流转只在 running 时执行，终态不再变更
        if (releaseRunning(release)) {
            String pausedReason = matchPauseThreshold(release, delivery);
            if (pausedReason != null) {
                release.setStatus(TriggerConfigReleaseStatus.paused(phase));
                release.setPausedReason(pausedReason);
                pauseInactiveDeliveries(release.getReleaseBatch(), phase);
            } else if (releaseStageFinished(release.getReleaseBatch(), phase)) {
                if (phase == TriggerConfigReleasePhase.ROLLBACK) {
                    // 回滚阶段结束（无论成功/失败/超时）批次直接转入发布结束终态，回滚结果保留在单车下发记录
                    release.setStatus(TriggerConfigReleaseStatus.FINISHED);
                } else if (failedCount > 0) {
                    release.setStatus(TriggerConfigReleaseStatus.failed(phase));
                } else if (timeoutCount > 0) {
                    release.setStatus(TriggerConfigReleaseStatus.timeout(phase));
                } else if (successCount.intValue() >= defaultInteger(release.getTotalVehicles(), 0)) {
                    release.setStatus(TriggerConfigReleaseStatus.success(phase));
                }
            }
        }
        release.setUpdater(operatorResolver.currentOperatorName());
        triggerConfigReleaseMapper.updateById(release);
    }

    private Long countStageDeliveries(String releaseBatch, TriggerConfigReleasePhase phase, TriggerConfigDeliveryStatus status) {
        return triggerConfigDeliveryMapper.selectCount(Wrappers.<TriggerConfigDeliveryDO>lambdaQuery()
                .eq(TriggerConfigDeliveryDO::getReleaseBatch, releaseBatch)
                .eq(TriggerConfigDeliveryDO::getReleasePhase, phase)
                .ne(TriggerConfigDeliveryDO::getDeleted, true)
                .eq(TriggerConfigDeliveryDO::getDeliveryStatus, status));
    }

    /**
     * 批次当前阶段是否已结束：本阶段不存在未到终态的下发记录。
     */
    private boolean releaseStageFinished(String releaseBatch, TriggerConfigReleasePhase phase) {
        Long activeCount = triggerConfigDeliveryMapper.selectCount(Wrappers.<TriggerConfigDeliveryDO>lambdaQuery()
                .eq(TriggerConfigDeliveryDO::getReleaseBatch, releaseBatch)
                .eq(TriggerConfigDeliveryDO::getReleasePhase, phase)
                .ne(TriggerConfigDeliveryDO::getDeleted, true)
                .in(TriggerConfigDeliveryDO::getDeliveryStatus, TriggerConfigDeliveryStatus.ACTIVE_STATUSES));
        return activeCount == 0;
    }

    private void advanceNextConfigDelivery(String releaseBatch) {
        if (!StringUtils.hasText(releaseBatch)) {
            return;
        }
        String lockKey = TriggerRedisKeyConstants.CONFIG_RELEASE_ADVANCE_LOCK + releaseBatch;
        RLock lock = redissonClient.getLock(lockKey);
        boolean locked = tryLock(lock, lockKey, 2, 30, TimeUnit.SECONDS);
        if (!locked) {
            return;
        }
        try {
            doAdvanceNextConfigDelivery(releaseBatch);
        } finally {
            unlock(lock);
        }
    }

    /**
     * 推进批次当前阶段的下一辆车下发，灰度、正式两个阶段各自串行推进，互不干扰。
     */
    private void doAdvanceNextConfigDelivery(String releaseBatch) {
        TriggerConfigReleaseDO release = findRelease(releaseBatch);
        if (release == null || !releaseRunning(release)) {
            return;
        }
        TriggerConfigReleasePhase phase = releasePhaseOf(release);
        Long sentCount = triggerConfigDeliveryMapper.selectCount(Wrappers.<TriggerConfigDeliveryDO>lambdaQuery()
                .eq(TriggerConfigDeliveryDO::getReleaseBatch, releaseBatch)
                .eq(TriggerConfigDeliveryDO::getReleasePhase, phase)
                .ne(TriggerConfigDeliveryDO::getDeleted, true)
                .in(TriggerConfigDeliveryDO::getDeliveryStatus, TriggerConfigDeliveryStatus.IN_FLIGHT_STATUSES));
        if (sentCount > 0) {
            return;
        }
        Long retryPendingCount = triggerConfigDeliveryMapper.selectCount(Wrappers.<TriggerConfigDeliveryDO>lambdaQuery()
                .eq(TriggerConfigDeliveryDO::getReleaseBatch, releaseBatch)
                .eq(TriggerConfigDeliveryDO::getReleasePhase, phase)
                .ne(TriggerConfigDeliveryDO::getDeleted, true)
                .eq(TriggerConfigDeliveryDO::getDeliveryStatus, TriggerConfigDeliveryStatus.RETRY_PENDING));
        if (retryPendingCount > 0) {
            return;
        }
        TriggerConfigDeliveryDO nextDelivery = triggerConfigDeliveryMapper.selectOne(Wrappers.<TriggerConfigDeliveryDO>lambdaQuery()
                .eq(TriggerConfigDeliveryDO::getReleaseBatch, releaseBatch)
                .eq(TriggerConfigDeliveryDO::getReleasePhase, phase)
                .ne(TriggerConfigDeliveryDO::getDeleted, true)
                .eq(TriggerConfigDeliveryDO::getDeliveryStatus, TriggerConfigDeliveryStatus.pending(phase))
                .orderByAsc(TriggerConfigDeliveryDO::getId)
                .last("limit 1"));
        if (nextDelivery == null) {
            return;
        }
        // 车辆离线不下发：直接置本阶段超时并记录原因，联动批次统计后继续推进下一辆。
        TriggerVehicleHeartbeatDO deliveryHeartbeat = resolveOnlineDeliveryVehicleHeartbeat(nextDelivery.getVehicleId());
        if (deliveryHeartbeat == null) {
            nextDelivery.setDeliveryStatus(TriggerConfigDeliveryStatus.timeout(phase));
            nextDelivery.setErrorReason(OFFLINE_SKIP_REASON);
            nextDelivery.setNextRetryAt(null);
            triggerConfigDeliveryMapper.updateById(nextDelivery);
            log.info("doAdvanceNextConfigDelivery,车辆离线跳过配置下发,releaseBatch={},phase={},vehicleId={},deliveryId={}",
                    releaseBatch, phase.getCode(), nextDelivery.getVehicleId(), nextDelivery.getDeliveryId());
            heartbeatLogService.logOfflineTaskSkip(nextDelivery, resolveDeliveryHeartbeatMap(List.of(nextDelivery.getVehicleId())).get(nextDelivery.getVehicleId()));
            refreshReleaseStatus(nextDelivery);
            refreshVehicleDeliveryStats(List.of(nextDelivery.getVehicleId()));
            doAdvanceNextConfigDelivery(releaseBatch);
            return;
        }
        // 车辆软件版本不匹配：直接置本阶段超时并记录原因（附配置要求与车辆实际版本），联动批次统计后继续推进下一辆
        if (deliveryHeartbeat != null && !isSoftwareVersionMatch(nextDelivery, deliveryHeartbeat)) {
            nextDelivery.setDeliveryStatus(TriggerConfigDeliveryStatus.timeout(phase));
            nextDelivery.setErrorReason(softwareVersionMismatchReason(nextDelivery, deliveryHeartbeat));
            nextDelivery.setNextRetryAt(null);
            triggerConfigDeliveryMapper.updateById(nextDelivery);
            log.info("doAdvanceNextConfigDelivery,车辆软件版本不匹配跳过配置下发,releaseBatch={},phase={},vehicleId={},deliveryId={},configSoftwareVersion={},vehicleSoftwareVersions={}",
                    releaseBatch, phase.getCode(), nextDelivery.getVehicleId(), nextDelivery.getDeliveryId(),
                    nextDelivery.getSoftwareVersion(), deliveryHeartbeat.getSoftwareVersions());
            refreshReleaseStatus(nextDelivery);
            refreshVehicleDeliveryStats(List.of(nextDelivery.getVehicleId()));
            doAdvanceNextConfigDelivery(releaseBatch);
            return;
        }
        TriggerConfigVersionDO configVersion = triggerConfigService.requireConfigVersion(nextDelivery.getConfigId(), nextDelivery.getVersion());
        // 实际发送时用最新心跳快照车辆软件版本，记录生效时的真实版本
        nextDelivery.setEffectiveSoftwareVersion(deliveryHeartbeat.getSoftwareVersions());
        nextDelivery.setMessageId(UUID.randomUUID().toString());
        nextDelivery.setDeliveryStatus(TriggerConfigDeliveryStatus.running(phase));
        nextDelivery.setSentAt(now());
        nextDelivery.setAckAt(null);
        nextDelivery.setErrorReason(null);
        nextDelivery.setNextRetryAt(null);
        triggerConfigDeliveryMapper.updateById(nextDelivery);
        publishConfigPush(configVersion, nextDelivery, releaseBatch, release.getGrayTag(),
                toEpochMilli(effectiveTimeOf(release)));
    }

    /**
     * 按批次当前阶段的暂停阈值判断是否需要暂停，灰度、正式各自使用自己的阈值配置。
     */
    private String matchPauseThreshold(TriggerConfigReleaseDO release, TriggerConfigDeliveryDO lastDelivery) {
        TriggerFailurePauseThresholdVO threshold = pauseThresholdOf(release);
        if (threshold == null) {
            return null;
        }
        int failureCount = defaultInteger(release.getFailureCount(), 0);
        int totalVehicles = Math.max(defaultInteger(release.getTotalVehicles(), 0), 1);
        Integer maxFailureCount = threshold.getMaxFailureCount();
        if (maxFailureCount != null && failureCount >= maxFailureCount) {
            return "失败车辆数达到暂停阈值：" + failureCount + "/" + maxFailureCount;
        }
        Integer maxFailureRatePercent = threshold.getMaxFailureRatePercent();
        if (maxFailureRatePercent != null && failureCount * 100 >= maxFailureRatePercent * totalVehicles) {
            return "失败率达到暂停阈值：实际 " + failureCount * 100 / totalVehicles + "%，阈值 " + maxFailureRatePercent + "%";
        }
        Integer checksumErrorCount = threshold.getChecksumErrorCount();
        if (checksumErrorCount != null) {
            Long count = triggerConfigDeliveryMapper.selectCount(Wrappers.<TriggerConfigDeliveryDO>lambdaQuery()
                    .eq(TriggerConfigDeliveryDO::getReleaseBatch, release.getReleaseBatch())
                    .eq(TriggerConfigDeliveryDO::getReleasePhase, releasePhaseOf(release))
                    .ne(TriggerConfigDeliveryDO::getDeleted, true)
                    .like(TriggerConfigDeliveryDO::getErrorReason, "checksum"));
            if (count >= checksumErrorCount) {
                return "校验失败次数达到暂停阈值：" + count + "/" + checksumErrorCount;
            }
        }
        return null;
    }

    /**
     * 软件版本不匹配的错误文案：附带配置要求与车辆实际版本，可直接从下发记录排查，无需翻日志。
     * 置为超时后必达任务（guaranteeUnsuccessfulDeliveries）持续扫描，车辆版本升级符合要求时自动下发。
     */
    private String softwareVersionMismatchReason(TriggerConfigDeliveryDO delivery, TriggerVehicleHeartbeatDO heartbeat) {
        Map<String, Object> softwareVersions = heartbeat.getSoftwareVersions();
        String vehicleVersions = CollectionUtils.isEmpty(softwareVersions) ? "未上报"
                : softwareVersions.entrySet().stream()
                .map(entry -> entry.getKey() + "=" + entry.getValue())
                .collect(Collectors.joining("、"));
        return "车辆软件版本与配置要求不匹配，跳过下发（配置要求：" + delivery.getSoftwareVersion()
                + "，需满足版本：" + defaultSoftwareVersionCompareOperator(delivery.getSoftwareVersionCompareOperator()).getCode()
                + defaultString(delivery.getMinSoftwareVersion(), "未设置")
                + "，车辆实际：" + vehicleVersions + "），待版本符合要求时自动下发";
    }

    private TriggerSoftwareVersionCompareOperator defaultSoftwareVersionCompareOperator(
            TriggerSoftwareVersionCompareOperator compareOperator) {
        return compareOperator != null
                ? compareOperator
                : TriggerSoftwareVersionCompareOperator.GREATER_THAN;
    }

    private String finalTimeoutReason(TriggerConfigDeliveryDO delivery) {
        int retriedTimes = defaultInteger(delivery.getRetryCount(), 0);
        int maxRetries = defaultInteger(
                delivery.getRetryStrategyJson() == null ? null : delivery.getRetryStrategyJson().getMaxRetries(), 0);
        int displayRetries = Math.max(retriedTimes, maxRetries);
        // 超时虽是本阶段终态，但必达任务（guaranteeUnsuccessfulDeliveries）会对每辆车最新的超时记录持续自动补发直至成功
        return "配置下发 ACK 超时，已重试 " + displayRetries + " 次仍未收到确认，系统将持续自动补发直至成功";
    }

    /**
     * 暂停批次当前阶段尚未开始下发的记录，已发出待 ACK 的记录保留原状，返回受影响车辆供统计刷新。
     */
    private List<String> pauseInactiveDeliveries(String releaseBatch, TriggerConfigReleasePhase phase) {
        List<TriggerConfigDeliveryDO> inactiveDeliveries = triggerConfigDeliveryMapper.selectList(Wrappers.<TriggerConfigDeliveryDO>lambdaQuery()
                .eq(TriggerConfigDeliveryDO::getReleaseBatch, releaseBatch)
                .eq(TriggerConfigDeliveryDO::getReleasePhase, phase)
                .ne(TriggerConfigDeliveryDO::getDeleted, true)
                .in(TriggerConfigDeliveryDO::getDeliveryStatus,
                        TriggerConfigDeliveryStatus.pending(phase),
                        TriggerConfigDeliveryStatus.RETRY_PENDING));
        if (inactiveDeliveries.isEmpty()) {
            return Collections.emptyList();
        }
        TriggerConfigDeliveryDO update = new TriggerConfigDeliveryDO();
        update.setDeliveryStatus(TriggerConfigDeliveryStatus.paused(phase));
        update.setNextRetryAt(null);
        triggerConfigDeliveryMapper.update(update, Wrappers.<TriggerConfigDeliveryDO>lambdaUpdate()
                .eq(TriggerConfigDeliveryDO::getReleaseBatch, releaseBatch)
                .eq(TriggerConfigDeliveryDO::getReleasePhase, phase)
                .ne(TriggerConfigDeliveryDO::getDeleted, true)
                .in(TriggerConfigDeliveryDO::getDeliveryStatus,
                        TriggerConfigDeliveryStatus.pending(phase),
                        TriggerConfigDeliveryStatus.RETRY_PENDING));
        return inactiveDeliveries.stream().map(TriggerConfigDeliveryDO::getVehicleId).distinct().toList();
    }

    /**
     * 刷新心跳表车辆维度下发统计：最近一次下发信息与终态计数，供车辆管理页面查询。
     * <p>
     * 统计以 trigger_config_delivery 为准重算（只计终态），避免重试/重置等状态回退导致增量计数漂移；
     * 与心跳 upsert 共用车辆心跳锁串行化同行写入，防止丢更新。
     */
    public void refreshVehicleDeliveryStats(Collection<String> vehicleIds) {
        if (CollectionUtils.isEmpty(vehicleIds)) {
            return;
        }
        Set<String> vins = new HashSet<>();
        for (String vehicleId : vehicleIds) {
            if (StringUtils.hasText(vehicleId)) {
                vins.add(vehicleId);
            }
        }
        if (vins.isEmpty()) {
            return;
        }
        List<TriggerConfigDeliveryDO> deliveries = triggerConfigDeliveryMapper.selectList(Wrappers.<TriggerConfigDeliveryDO>lambdaQuery()
                .in(TriggerConfigDeliveryDO::getVehicleId, vins)
                .ne(TriggerConfigDeliveryDO::getDeleted, true));
        Map<String, TriggerConfigDeliveryDO> latestByVehicle = new HashMap<>();
        Map<String, Integer> successCounts = new HashMap<>();
        Map<String, Integer> failedCounts = new HashMap<>();
        for (TriggerConfigDeliveryDO delivery : deliveries) {
            TriggerConfigDeliveryStatus status = delivery.getDeliveryStatus();
            if (status == null) {
                continue;
            }
            if (status.isTerminal()) {
                if (status.isSuccess()) {
                    successCounts.merge(delivery.getVehicleId(), 1, Integer::sum);
                } else {
                    failedCounts.merge(delivery.getVehicleId(), 1, Integer::sum);
                }
            }
            latestByVehicle.merge(delivery.getVehicleId(), delivery,
                    (current, candidate) -> isLaterDelivery(candidate, current) ? candidate : current);
        }
        for (String vin : vins) {
            refreshSingleVehicleDeliveryStats(vin, latestByVehicle.get(vin),
                    defaultInteger(successCounts.get(vin), 0), defaultInteger(failedCounts.get(vin), 0));
        }
    }

    private void refreshSingleVehicleDeliveryStats(String vin, TriggerConfigDeliveryDO latest, int successCount, int failedCount) {
        String lockKey = TriggerRedisKeyConstants.VEHICLE_HEARTBEAT_LOCK + vin;
        RLock lock = redissonClient.getLock(lockKey);
        boolean locked = tryLock(lock, lockKey, 1, 5, TimeUnit.SECONDS);
        if (!locked) {
            log.warn("refreshVehicleDeliveryStats,获取车辆心跳锁失败,跳过本次刷新,vin={}", vin);
            return;
        }
        try {
            TriggerVehicleHeartbeatDO heartbeat = triggerVehicleHeartbeatMapper.selectOne(Wrappers.<TriggerVehicleHeartbeatDO>lambdaQuery()
                    .eq(TriggerVehicleHeartbeatDO::getVin, vin)
                    .last("limit 1"));
            if (heartbeat == null) {
                // 车辆未上报过心跳但已纳入 Trigger 管理（被下发 targeting），先建离线记录
                heartbeat = TriggerVehicleHeartbeatDO.builder()
                        .vin(vin)
                        .tenantId(TriggerConstants.DEFAULT_TENANT_ID)
                        .onlineStatus(TriggerVehicleOnlineStatus.OFFLINE)
                        .build();
            }
            if (latest != null) {
                heartbeat.setLastDeliveryId(latest.getDeliveryId());
                heartbeat.setLastReleaseBatch(latest.getReleaseBatch());
                heartbeat.setLastDeliveryStatus(latest.getDeliveryStatus());
                heartbeat.setLastDeliveryTime(latest.getUpdateTime());
            }
            heartbeat.setDeliveryTotalCount(successCount + failedCount);
            heartbeat.setDeliverySuccessCount(successCount);
            heartbeat.setDeliveryFailedCount(failedCount);
            if (heartbeat.getId() == null) {
                triggerVehicleHeartbeatMapper.insert(heartbeat);
            } else {
                triggerVehicleHeartbeatMapper.updateById(heartbeat);
            }
        } finally {
            unlock(lock);
        }
    }

    /**
     * 比较两条下发记录的新旧：优先比较更新时间，时间相同或缺失时比较主键。
     */
    private boolean isLaterDelivery(TriggerConfigDeliveryDO candidate, TriggerConfigDeliveryDO current) {
        LocalDateTime candidateTime = candidate.getUpdateTime() != null ? candidate.getUpdateTime() : candidate.getCreateTime();
        LocalDateTime currentTime = current.getUpdateTime() != null ? current.getUpdateTime() : current.getCreateTime();
        if (candidateTime == null || currentTime == null || candidateTime.equals(currentTime)) {
            return candidate.getId() != null && (current.getId() == null || candidate.getId() > current.getId());
        }
        return candidateTime.isAfter(currentTime);
    }

    private void markDeliveryRetryOrFinal(TriggerConfigDeliveryDO delivery,
                                          TriggerConfigDeliveryStatus finalStatus,
                                          String errorReason) {
        LocalDateTime nextRetryAt = nextRetryAt(delivery);
        if (nextRetryAt == null) {
            delivery.setDeliveryStatus(finalStatus);
            delivery.setErrorReason(errorReason);
            delivery.setNextRetryAt(null);
            return;
        }
        delivery.setDeliveryStatus(TriggerConfigDeliveryStatus.RETRY_PENDING);
        delivery.setErrorReason(null);
        delivery.setNextRetryAt(nextRetryAt);
    }

    private LocalDateTime nextRetryAt(TriggerConfigDeliveryDO delivery) {
        if (retryExhausted(delivery)) {
            return null;
        }
        int retryIntervalSeconds = defaultInteger(
                delivery.getRetryStrategyJson() == null ? null : delivery.getRetryStrategyJson().getRetryIntervalSeconds(), 30);
        return now().plusSeconds(retryIntervalSeconds);
    }

    private boolean retryExhausted(TriggerConfigDeliveryDO delivery) {
        int maxRetries = defaultInteger(
                delivery.getRetryStrategyJson() == null ? null : delivery.getRetryStrategyJson().getMaxRetries(), 0);
        return defaultInteger(delivery.getRetryCount(), 0) >= maxRetries;
    }
}
