package com.deepway.adc.data.collection.service.trigger;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.*;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerConfigDO;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerConfigVersionDO;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerDefDO;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerDefVersionDO;
import com.deepway.adc.data.collection.dal.postgresql.trigger.TriggerConfigMapper;
import com.deepway.adc.data.collection.dal.postgresql.trigger.TriggerConfigVersionMapper;
import com.deepway.adc.data.collection.dal.postgresql.trigger.TriggerDefMapper;
import com.deepway.adc.data.collection.dal.postgresql.trigger.TriggerDefVersionMapper;
import com.deepway.adc.data.collection.enums.trigger.TriggerConfigStatus;
import com.deepway.adc.data.collection.enums.trigger.TriggerConfigVersionStatus;
import com.deepway.adc.data.collection.enums.trigger.TriggerConstants;
import com.deepway.adc.data.collection.enums.trigger.TriggerDefVersionStatus;
import com.deepway.adc.data.collection.enums.trigger.TriggerSoftwareVersionCompareOperator;
import com.deepway.adc.data.collection.enums.trigger.TriggerSoftwareVersion;
import com.deepway.adc.data.collection.mq.message.trigger.TriggerConfigTriggerItem;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.fasterxml.jackson.core.JsonProcessingException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.CollectionUtils;
import org.springframework.util.StringUtils;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.nio.charset.StandardCharsets;
import java.util.Objects;
import java.util.function.Consumer;

import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.OBJECT_MAPPER;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.defaultString;
import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.invalidParamException;

/**
 * Trigger 配置域服务：触发器定义、Trigger 配置、配置版本的 CRUD 与回滚。
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class TriggerConfigService {

    private final TriggerDefMapper triggerDefMapper;
    private final TriggerDefVersionMapper triggerDefVersionMapper;
    private final TriggerConfigMapper triggerConfigMapper;
    private final TriggerConfigVersionMapper triggerConfigVersionMapper;
    private final TriggerOperatorResolver operatorResolver;
    private final TriggerDefSchemaValidator triggerDefSchemaValidator;

    public TriggerDefDO createTriggerDef(TriggerDefReqVO reqVO) {
//        triggerDefSchemaValidator.validate(reqVO, reqVO.getTriggerId());
        validateTriggerDefUnique(reqVO.getTriggerId(), reqVO.getName());
        String operator = operatorResolver.currentOperatorName();
        TriggerDefDO data = buildTriggerDef(reqVO);
        data.setCreator(operator);
        data.setUpdater(operator);
        triggerDefMapper.insert(data);
        return data;
    }

    public TriggerDefDO updateTriggerDef(Long id, TriggerDefReqVO reqVO) {
        TriggerDefDO data = triggerDefMapper.selectById(id);
        if (data == null) {
            throw new IllegalArgumentException("trigger_def not found: id=" + id);
        }
        // 仅更新元数据字段，内容字段通过创建规则版本修改
        data.setName(reqVO.getName());
        data.setDescription(reqVO.getDescription());
        data.setTriggerType(reqVO.getTriggerType());
        data.setEnabled(reqVO.getEnabled());
        data.setPriority(reqVO.getPriority() != null ? reqVO.getPriority().getCode() : null);
        data.setOwnerTeam(reqVO.getOwnerTeam());
        data.setUpdater(operatorResolver.currentOperatorName());
        triggerDefMapper.updateById(data);
        return data;
    }

    public PageResult<TriggerDefDO> listTriggerDefs(TriggerDefPageReqVO reqVO) {
        LambdaQueryWrapper<TriggerDefDO> query = Wrappers.lambdaQuery();
        query.like(StringUtils.hasText(reqVO.getTriggerId()), TriggerDefDO::getTriggerId, reqVO.getTriggerId())
                .like(StringUtils.hasText(reqVO.getName()), TriggerDefDO::getName, reqVO.getName())
                .eq(StringUtils.hasText(reqVO.getTriggerType()), TriggerDefDO::getTriggerType, reqVO.getTriggerType())
                .eq(StringUtils.hasText(reqVO.getPriority()), TriggerDefDO::getPriority, reqVO.getPriority())
                .eq(reqVO.getEnabled() != null, TriggerDefDO::getEnabled, reqVO.getEnabled())
                .ge(reqVO.getCreateTimeStart() != null, TriggerDefDO::getCreateTime, reqVO.getCreateTimeStart())
                .le(reqVO.getCreateTimeEnd() != null, TriggerDefDO::getCreateTime, reqVO.getCreateTimeEnd())
                .ne(TriggerDefDO::getDeleted, true)
                .orderByDesc(TriggerDefDO::getEnabled)
                .orderByDesc(TriggerDefDO::getUpdateTime);
        Page<TriggerDefDO> page = triggerDefMapper.selectPage(new Page<>(reqVO.getPageNo(), reqVO.getPageSize()), query);
        return new PageResult<>(page.getRecords(), page.getTotal());
    }

    @Transactional(rollbackFor = Exception.class)
    public void deleteTriggerDef(Long id) {
        TriggerDefDO data = triggerDefMapper.selectById(id);
        if (data == null) {
            throw new IllegalArgumentException("trigger_def not found: id=" + id);
        }
        // 物理删除该规则下全部版本
        triggerDefVersionMapper.delete(Wrappers.<TriggerDefVersionDO>lambdaQuery()
                .eq(TriggerDefVersionDO::getTriggerId, data.getTriggerId()));
        // 物理删除规则本身
        triggerDefMapper.deleteById(id);
    }

    public TriggerConfigDO createTriggerConfig(TriggerConfigReqVO reqVO) {
        String configId = generateConfigId(reqVO.getVehicleType());
        validateTriggerConfigUnique(configId, reqVO.getConfigName(), reqVO.getVehicleType(), reqVO.getSoftwareVersion());
        String operator = operatorResolver.currentOperatorName();
        TriggerConfigDO data = TriggerConfigDO.builder()
                .configId(configId)
                .configName(reqVO.getConfigName())
                .vehicleType(reqVO.getVehicleType())
                .softwareVersion(reqVO.getSoftwareVersion() != null ? reqVO.getSoftwareVersion() : TriggerSoftwareVersion.RD_AND_STABLE)
                .minSoftwareVersion(reqVO.getMinSoftwareVersion())
                .softwareVersionCompareOperator(defaultSoftwareVersionCompareOperator(reqVO.getSoftwareVersionCompareOperator()))
                .description(reqVO.getDescription())
                // 新建配置前端不传状态时，后端默认落库草稿
                .status(reqVO.getStatus() != null ? reqVO.getStatus() : TriggerConfigStatus.DRAFT)
                .creator(operator)
                .updater(operator)
                .tenantId(TriggerConstants.DEFAULT_TENANT_ID)
                .deleted(false)
                .build();
        triggerConfigMapper.insert(data);
        return data;
    }

    /**
     * 复制配置：基于源配置创建新车型/软件版本的配置，仅复制配置主表，配置版本由前端自行创建。
     */
    public TriggerConfigDO copyTriggerConfig(TriggerConfigCopyReqVO reqVO) {
        // 1. 查找源配置（确认存在）
        requireTriggerConfig(reqVO.getSourceConfigId());
        // 2. 创建新配置
        String configId = generateConfigId(reqVO.getVehicleType());
        validateTriggerConfigUnique(configId, reqVO.getConfigName(), reqVO.getVehicleType(), reqVO.getSoftwareVersion());
        String operator = operatorResolver.currentOperatorName();
        TriggerConfigDO newConfig = TriggerConfigDO.builder()
                .configId(configId)
                .configName(reqVO.getConfigName())
                .vehicleType(reqVO.getVehicleType())
                .softwareVersion(reqVO.getSoftwareVersion())
                .minSoftwareVersion(reqVO.getMinSoftwareVersion())
                .softwareVersionCompareOperator(defaultSoftwareVersionCompareOperator(reqVO.getSoftwareVersionCompareOperator()))
                .description(reqVO.getDescription())
                .status(TriggerConfigStatus.DRAFT)
                .creator(operator)
                .updater(operator)
                .tenantId(TriggerConstants.DEFAULT_TENANT_ID)
                .deleted(false)
                .build();
        triggerConfigMapper.insert(newConfig);
        log.info("copyTriggerConfig,复制配置,sourceConfigId={},newConfigId={},vehicleType={},softwareVersion={}", reqVO.getSourceConfigId(), configId, reqVO.getVehicleType(), reqVO.getSoftwareVersion().getCode());
        return newConfig;
    }

    public PageResult<TriggerConfigDO> listTriggerConfigs(TriggerConfigPageReqVO reqVO) {
        LambdaQueryWrapper<TriggerConfigDO> query = Wrappers.lambdaQuery();
        query.eq(StringUtils.hasText(reqVO.getConfigId()), TriggerConfigDO::getConfigId, reqVO.getConfigId())
                .like(StringUtils.hasText(reqVO.getConfigName()), TriggerConfigDO::getConfigName, reqVO.getConfigName())
                .in(!CollectionUtils.isEmpty(reqVO.getStatus()), TriggerConfigDO::getStatus, reqVO.getStatus())
                .eq(StringUtils.hasText(reqVO.getCreator()), TriggerConfigDO::getCreator, reqVO.getCreator())
                .ge(reqVO.getCreateTimeStart() != null, TriggerConfigDO::getCreateTime, reqVO.getCreateTimeStart())
                .le(reqVO.getCreateTimeEnd() != null, TriggerConfigDO::getCreateTime, reqVO.getCreateTimeEnd())
                .ne(TriggerConfigDO::getDeleted, true)
                .orderByDesc(TriggerConfigDO::getUpdateTime);
        Page<TriggerConfigDO> page = triggerConfigMapper.selectPage(new Page<>(reqVO.getPageNo(), reqVO.getPageSize()), query);
        return new PageResult<>(page.getRecords(), page.getTotal());
    }

    public TriggerConfigDO updateTriggerConfig(Long id, TriggerConfigReqVO reqVO) {
        TriggerConfigDO data = triggerConfigMapper.selectById(id);
        if (data == null) {
            throw new IllegalArgumentException("trigger_config not found: id=" + id);
        }
        validateConfigVehicleTypeUnique(reqVO.getVehicleType(), reqVO.getSoftwareVersion(), id);
        data.setConfigName(reqVO.getConfigName());
        data.setVehicleType(reqVO.getVehicleType());
        data.setSoftwareVersion(reqVO.getSoftwareVersion() != null ? reqVO.getSoftwareVersion() : data.getSoftwareVersion());
        data.setMinSoftwareVersion(reqVO.getMinSoftwareVersion() != null ? reqVO.getMinSoftwareVersion() : data.getMinSoftwareVersion());
        data.setSoftwareVersionCompareOperator(reqVO.getSoftwareVersionCompareOperator() != null
                ? reqVO.getSoftwareVersionCompareOperator()
                : defaultSoftwareVersionCompareOperator(data.getSoftwareVersionCompareOperator()));
        data.setDescription(reqVO.getDescription());
        data.setStatus(reqVO.getStatus());
        data.setUpdater(operatorResolver.currentOperatorName());
        triggerConfigMapper.updateById(data);
        return data;
    }

    @Transactional(rollbackFor = Exception.class)
    public void deleteTriggerConfig(Long id) {
        TriggerConfigDO data = triggerConfigMapper.selectById(id);
        if (data == null) {
            throw new IllegalArgumentException("trigger_config not found: id=" + id);
        }
        // 先物理删除版本，避免配置删除后留下孤立版本记录。
        triggerConfigVersionMapper.delete(Wrappers.<TriggerConfigVersionDO>lambdaQuery()
                .eq(TriggerConfigVersionDO::getConfigId, data.getConfigId()));
        triggerConfigMapper.deleteById(id);
    }

    @Transactional(rollbackFor = Exception.class)
    public TriggerConfigVersionDO createConfigVersions(TriggerConfigVersionReqVO reqVO) {
        return createConfigVersion(reqVO.getConfigId(), reqVO.getTriggerRefs(), reqVO.getGlobalSetting(),
                reqVO.getSignalSources(), reqVO.getGrayReleaseRules(), reqVO.getComment());
    }

    @Transactional(rollbackFor = Exception.class)
    public TriggerConfigVersionDO importConfigVersion(TriggerConfigVersionImportReqVO reqVO) {
        String operator = operatorResolver.currentOperatorName();
        TriggerConfigDO config = requireTriggerConfig(reqVO.getConfigId());
        Integer nextVersion = nextVersion(reqVO.getConfigId());
        Map<String, Object> imported = reqVO.getConfigJson();
        // 从导入 JSON 提取各段
        Object triggers = imported.get("triggers");
        Map<String, Object> globalSetting = (Map<String, Object>) imported.getOrDefault("global_settings", Collections.emptyMap());
        Map<String, Object> signalSources = (Map<String, Object>) imported.getOrDefault("signal_sources", Collections.emptyMap());
        Map<String, Object> grayReleaseRules = (Map<String, Object>) imported.getOrDefault("gray_release_rules", Collections.emptyMap());
        // 用正确的元数据重建 configJson
        Map<String, Object> configJson = new LinkedHashMap<>();
        configJson.put("config_id", config.getConfigId());
        configJson.put("config_name", config.getConfigName());
        configJson.put("version", nextVersion);
        configJson.put("triggers", triggers);
        configJson.put("global_settings", globalSetting);
        configJson.put("signal_sources", signalSources);
        configJson.put("gray_release_rules", grayReleaseRules);
        TriggerConfigVersionDO data = TriggerConfigVersionDO.builder()
                .configId(reqVO.getConfigId())
                .vehicleType(config.getVehicleType())
                .version(nextVersion)
                .configJson(configJson)
                .globalSetting(globalSetting)
                .signalSources(signalSources)
                .grayReleaseRules(grayReleaseRules)
                .comment(reqVO.getComment())
                .jsonImport(true)
                .status(TriggerConfigVersionStatus.DRAFT)
                .creator(operator)
                .updater(operator)
                .tenantId(TriggerConstants.DEFAULT_TENANT_ID)
                .deleted(false)
                .build();
        triggerConfigVersionMapper.insert(data);
        syncChecksumFromStored(data);
        config.setCurrentVersion(nextVersion);
        config.setUpdater(operator);
        triggerConfigMapper.updateById(config);
        // 对 triggers 中缺失的规则定义自动创建
        ensureTriggerDefsFromImport(triggers);
        return data;
    }

    /**
     * 遍历导入的 triggers 列表，对不存在对应规则定义的条目自动创建 trigger_def（默认禁用，操作人 system）及其第一个版本。
     */
    @SuppressWarnings("unchecked")
    private void ensureTriggerDefsFromImport(Object triggers) {
        try {
            if (!(triggers instanceof List<?> triggerList) || triggerList.isEmpty()) {
                return;
            }
            String systemUser = "system";
            for (Object item : triggerList) {
                if (!(item instanceof Map<?, ?> triggerItem)) {
                    continue;
                }
                String triggerId = Objects.toString(triggerItem.get("trigger_id"), null);
                if (!StringUtils.hasText(triggerId)) {
                    continue;
                }
                TriggerDefDO existing = selectTriggerDefIncludeDeleted(triggerId);
                if (existing != null && !Boolean.TRUE.equals(existing.getDeleted())) {
                    continue;
                }
                TriggerDefDO defRecord;
                if (existing != null) {
                    // 已逻辑删除的规则定义，恢复并更新元数据
                    existing.setName(Objects.toString(triggerItem.get("name"), triggerId));
                    existing.setDescription(Objects.toString(triggerItem.get("description"), null));
                    existing.setTriggerType(Objects.toString(triggerItem.get("type"), null));
                    existing.setEnabled(false);
                    existing.setPriority(Objects.toString(triggerItem.get("priority"), null));
                    existing.setDeleted(false);
                    existing.setUpdater(systemUser);
                    triggerDefMapper.updateById(existing);
                    defRecord = existing;
                } else {
                    // 自动创建规则定义（默认禁用）
                    TriggerDefDO def = TriggerDefDO.builder()
                            .triggerId(triggerId)
                            .name(Objects.toString(triggerItem.get("name"), triggerId))
                            .description(Objects.toString(triggerItem.get("description"), null))
                            .triggerType(Objects.toString(triggerItem.get("type"), null))
                            .enabled(false)
                            .priority(Objects.toString(triggerItem.get("priority"), null))
                            .currentVersion(1)
                            .creator(systemUser)
                            .updater(systemUser)
                            .tenantId(TriggerConstants.DEFAULT_TENANT_ID)
                            .deleted(false)
                            .build();
                    triggerDefMapper.insert(def);
                    defRecord = def;
                }
                // 自动创建规则版本（如已有历史版本则自动续编）
                Integer version = nextDefVersion(triggerId);
                TriggerDefVersionDO defVersion = TriggerDefVersionDO.builder()
                        .triggerId(triggerId)
                        .version(version)
                        .conditions((Map<String, Object>) triggerItem.get("conditions"))
                        .dataCollection((Map<String, Object>) triggerItem.get("data_collection"))
                        .uploadPolicy((Map<String, Object>) triggerItem.get("upload_policy"))
                        .logConfig((Map<String, Object>) triggerItem.get("log_config"))
                        .topicGroups((Map<String, Object>) triggerItem.get("topic_groups"))
                        .region((Map<String, Object>) triggerItem.get("region"))
                        .schedule((Map<String, Object>) triggerItem.get("schedule"))
                        .wakeUpCdcuRecord((Boolean) triggerItem.get("wake_up_cdcu_record"))
                        .comment("JSON 导入自动创建")
                        .status(TriggerDefVersionStatus.DRAFT)
                        .creator(systemUser)
                        .updater(systemUser)
                        .tenantId(TriggerConstants.DEFAULT_TENANT_ID)
                        .deleted(false)
                        .build();
                triggerDefVersionMapper.insert(defVersion);
                // 同步规则当前版本号
                defRecord.setCurrentVersion(version);
                defRecord.setUpdater(systemUser);
                triggerDefMapper.updateById(defRecord);
                log.info("ensureTriggerDefsFromImport,自动创建/恢复规则定义,triggerId={},version={}", triggerId, version);
            }
        } catch (Exception e) {
            log.warn("ensureTriggerDefsFromImport,自动创建规则定义异常,Exception={}", e.getMessage(), e);
        }
    }

    @Transactional(rollbackFor = Exception.class)
    public TriggerConfigVersionDO updateConfigVersion(Long id, TriggerConfigVersionUpdateReqVO reqVO) {
        TriggerConfigVersionDO data = requireConfigVersion(id);
        // 已发布版本的 config_json 已下发车端，修改会破坏验签 checksum 一致性
        if (TriggerConfigVersionStatus.RELEASED.equals(data.getStatus())) {
            throw invalidParamException("已发布的配置版本不允许修改");
        }
        if (reqVO.getStatus() != null) {
            data.setStatus(reqVO.getStatus());
        }
        if (reqVO.getComment() != null) {
            data.setComment(reqVO.getComment());
        }
        // 三段配置与 config_json 内同名字段同源，修改后需同步进快照并重算 checksum
        boolean configChanged = false;
        // configJson 整体替换：作为基础快照，后续单独字段仍可覆盖
        if (reqVO.getConfigJson() != null) {
            Map<String, Object> newConfigJson = new LinkedHashMap<>(reqVO.getConfigJson());
            data.setConfigJson(newConfigJson);
            // 从新 configJson 同步三段配置列，保持列与快照一致
            data.setGlobalSetting((Map<String, Object>) newConfigJson.get("global_settings"));
            data.setSignalSources((Map<String, Object>) newConfigJson.get("signal_sources"));
            data.setGrayReleaseRules((Map<String, Object>) newConfigJson.get("gray_release_rules"));
            configChanged = true;
        }
        if (reqVO.getGlobalSetting() != null) {
            data.setGlobalSetting(reqVO.getGlobalSetting());
            data.getConfigJson().put("global_settings", reqVO.getGlobalSetting());
            configChanged = true;
        }
        if (reqVO.getSignalSources() != null) {
            data.setSignalSources(reqVO.getSignalSources());
            data.getConfigJson().put("signal_sources", reqVO.getSignalSources());
            configChanged = true;
        }
        if (reqVO.getGrayReleaseRules() != null) {
            data.setGrayReleaseRules(reqVO.getGrayReleaseRules());
            data.getConfigJson().put("gray_release_rules", reqVO.getGrayReleaseRules());
            configChanged = true;
        }
        // triggers 段按传入的 triggerRefs 查询规则版本快照重建，RELEASED 版本已在前置校验中拦截
        if (!CollectionUtils.isEmpty(reqVO.getTriggerRefs())) {
            data.getConfigJson().put("triggers", buildTriggerItems(reqVO.getTriggerRefs()));
            configChanged = true;
        }
        data.setUpdater(operatorResolver.currentOperatorName());
        triggerConfigVersionMapper.updateById(data);
        if (configChanged) {
            // config_json 变更后基于 DB 落库值重算 checksum，保证与车端验签串一致
            syncChecksumFromStored(data);
        }
        return data;
    }

    public PageResult<TriggerConfigVersionDO> listConfigVersions(TriggerConfigVersionPageReqVO reqVO) {
        LambdaQueryWrapper<TriggerConfigVersionDO> query = Wrappers.lambdaQuery();
        query.eq(StringUtils.hasText(reqVO.getConfigId()), TriggerConfigVersionDO::getConfigId, reqVO.getConfigId())
                .eq(reqVO.getVersion() != null, TriggerConfigVersionDO::getVersion, reqVO.getVersion())
                .in(!CollectionUtils.isEmpty(reqVO.getStatus()), TriggerConfigVersionDO::getStatus, reqVO.getStatus())
                .eq(StringUtils.hasText(reqVO.getCreator()), TriggerConfigVersionDO::getCreator, reqVO.getCreator())
                .ge(reqVO.getCreateTimeStart() != null, TriggerConfigVersionDO::getCreateTime, reqVO.getCreateTimeStart())
                .le(reqVO.getCreateTimeEnd() != null, TriggerConfigVersionDO::getCreateTime, reqVO.getCreateTimeEnd())
                .ne(TriggerConfigVersionDO::getDeleted, true)
                .orderByDesc(TriggerConfigVersionDO::getConfigId)
                .orderByDesc(TriggerConfigVersionDO::getVersion);
        Page<TriggerConfigVersionDO> page = triggerConfigVersionMapper.selectPage(
                new Page<>(reqVO.getPageNo(), reqVO.getPageSize()), query);
        return new PageResult<>(page.getRecords(), page.getTotal());
    }

    @Transactional(rollbackFor = Exception.class)
    public TriggerConfigVersionDO rollbackConfig(TriggerRollbackReqVO reqVO) {
        String configId = reqVO.getConfigId();
        TriggerConfigVersionDO target = requireConfigVersion(configId, reqVO.getTargetVersion());
        TriggerConfigDO config = requireTriggerConfig(configId);
        String operator = operatorResolver.currentOperatorName();
        Integer nextVersion = nextVersion(configId);
        Map<String, Object> configJson = new LinkedHashMap<>(target.getConfigJson());
        configJson.put("config_id", configId);
        configJson.put("config_name", config.getConfigName());
        configJson.put("version", nextVersion);
        configJson.put("global_settings", target.getGlobalSetting());
        configJson.put("signal_sources", target.getSignalSources());
        configJson.put("gray_release_rules", target.getGrayReleaseRules());

        TriggerConfigVersionDO data = TriggerConfigVersionDO.builder()
                .configId(configId)
                .vehicleType(config.getVehicleType())
                .version(nextVersion)
                .configJson(configJson)
                .globalSetting(target.getGlobalSetting())
                .signalSources(target.getSignalSources())
                .grayReleaseRules(target.getGrayReleaseRules())
                .comment(defaultString(reqVO.getComment(), "rollback to version " + reqVO.getTargetVersion()))
                .jsonImport(false)
                .status(TriggerConfigVersionStatus.DRAFT)
                .creator(operator)
                .updater(operator)
                .tenantId(TriggerConstants.DEFAULT_TENANT_ID)
                .deleted(false)
                .build();
        triggerConfigVersionMapper.insert(data);
        syncChecksumFromStored(data);
        config.setCurrentVersion(nextVersion);
        config.setUpdater(operator);
        triggerConfigMapper.updateById(config);
        return data;
    }

    private TriggerConfigVersionDO createConfigVersion(String configId, List<TriggerDefRef> triggerRefs,
                                                       Map<String, Object> globalSetting,
                                                       Map<String, Object> signalSources,
                                                       Map<String, Object> grayReleaseRules, String comment) {
        TriggerConfigDO config = requireTriggerConfig(configId);
        String operator = operatorResolver.currentOperatorName();
        Integer nextVersion = nextVersion(configId);
        Map<String, Object> configJson = buildConfigJson(config, nextVersion, triggerRefs, globalSetting, signalSources, grayReleaseRules);

        TriggerConfigVersionDO data = TriggerConfigVersionDO.builder()
                .configId(configId)
                .vehicleType(config.getVehicleType())
                .version(nextVersion)
                .configJson(configJson)
                .globalSetting(globalSetting)
                .signalSources(signalSources)
                .grayReleaseRules(grayReleaseRules)
                .comment(comment)
                .jsonImport(false)
                .status(TriggerConfigVersionStatus.DRAFT)
                .creator(operator)
                .updater(operator)
                .tenantId(TriggerConstants.DEFAULT_TENANT_ID)
                .deleted(false)
                .build();
        triggerConfigVersionMapper.insert(data);
        syncChecksumFromStored(data);
        config.setCurrentVersion(nextVersion);
        config.setUpdater(operator);
        triggerConfigMapper.updateById(config);
        return data;
    }

    /**
     * 规则版本引用由前端传入，后端按 trigger_def_version 快照组装 config_json.triggers 落库。
     */
    private Map<String, Object> buildConfigJson(TriggerConfigDO config, Integer version, List<TriggerDefRef> triggerRefs,
                                                Map<String, Object> globalSetting, Map<String, Object> signalSources,
                                                Map<String, Object> grayReleaseRules) {
        if (CollectionUtils.isEmpty(triggerRefs)) {
            throw new IllegalArgumentException("triggerRefs must not be empty");
        }

        Map<String, Object> configJson = new LinkedHashMap<>();
        configJson.put("config_id", config.getConfigId());
        configJson.put("config_name", config.getConfigName());
        configJson.put("version", version);
        // 不直接序列化实体，转换为与车端协议字段固定的下发结构
        configJson.put("triggers", buildTriggerItems(triggerRefs));
        configJson.put("global_settings", globalSetting);
        configJson.put("signal_sources", signalSources);
        configJson.put("gray_release_rules", grayReleaseRules);
        return configJson;
    }

    /**
     * 按 triggerRefs 顺序查询规则版本快照并转换为下发条目，缺失版本时抛异常；
     * 新建版本快照与版本更新重建 triggers 段共用，保证两者结构一致。
     */
    private List<TriggerConfigTriggerItem> buildTriggerItems(List<TriggerDefRef> triggerRefs) {
        List<TriggerConfigTriggerItem> items = new ArrayList<>();
        List<String> missingRefs = new ArrayList<>();
        for (TriggerDefRef ref : triggerRefs) {
            TriggerDefVersionDO version = triggerDefVersionMapper.selectOne(Wrappers.<TriggerDefVersionDO>lambdaQuery()
                    .eq(TriggerDefVersionDO::getTriggerId, ref.getTriggerId())
                    .eq(TriggerDefVersionDO::getVersion, ref.getVersion())
                    .ne(TriggerDefVersionDO::getDeleted, true)
                    .last("limit 1"));
            if (version == null) {
                missingRefs.add(ref.getTriggerId() + "@v" + ref.getVersion());
                continue;
            }
            items.add(toConfigTriggerItemFromVersion(version));
        }
        if (!missingRefs.isEmpty()) {
            throw new IllegalArgumentException("trigger def versions not found: " + String.join(",", missingRefs));
        }
        return items;
    }

    /**
     * 将规则版本快照转换为下发条目，最外层字段按车端协议固定输出；
     * data_collection / upload_policy / log_config / region / schedule 内部结构不固定，直接透传 JSONB 内容。
     * topic_groups 只提取规则版本 JSONB 中的同名数组，避免下发时额外嵌套一层对象。
     */
    private TriggerConfigTriggerItem toConfigTriggerItemFromVersion(TriggerDefVersionDO version) {
        // 查规则元数据获取 name/description/type/enabled/priority
        TriggerDefDO def = selectTriggerDef(version.getTriggerId());
        Map<String, Object> dataCollection = new LinkedHashMap<>(
                version.getDataCollection() == null ? Collections.emptyMap() : version.getDataCollection());
        return TriggerConfigTriggerItem.builder()
                .triggerId(version.getTriggerId())
                .version(version.getVersion())
                .name(def != null ? def.getName() : null)
                .description(def != null ? def.getDescription() : null)
                .type(def != null ? def.getTriggerType() : null)
                .enabled(def != null ? def.getEnabled() : null)
                .priority(def != null ? def.getPriority() : null)
                .conditions(version.getConditions() == null ? Collections.emptyMap() : version.getConditions())
                .dataCollection(dataCollection)
                .logConfig(version.getLogConfig() == null ? Collections.emptyMap() : version.getLogConfig())
                .topicGroups(extractTopicGroups(version.getTopicGroups()))
                .uploadPolicy(version.getUploadPolicy() == null ? Collections.emptyMap() : version.getUploadPolicy())
                .region(version.getRegion() == null ? Collections.emptyMap() : version.getRegion())
                .schedule(version.getSchedule() == null ? Collections.emptyMap() : version.getSchedule())
                .wakeUpCdcuRecord(version.getWakeUpCdcuRecord())
                .build();
    }

    private List<String> extractTopicGroups(Map<String, Object> topicGroups) {
        if (topicGroups == null || !(topicGroups.get("topic_groups") instanceof List<?> values)) {
            return Collections.emptyList();
        }
        return values.stream()
                .filter(Objects::nonNull)
                .map(Object::toString)
                .toList();
    }

    // ==================== Trigger Def Version ====================

    @Transactional(rollbackFor = Exception.class)
    public TriggerDefVersionDO createDefVersion(TriggerDefVersionReqVO reqVO) {
        TriggerDefDO def = requireTriggerDef(reqVO.getTriggerId());
        String operator = operatorResolver.currentOperatorName();
        Integer nextVersion = nextDefVersion(reqVO.getTriggerId());
        TriggerDefVersionDO data = createDefVersionInternal(reqVO.getTriggerId(), nextVersion,
                reqVO.getConditions(), reqVO.getDataCollection(), reqVO.getUploadPolicy(),
                reqVO.getLogConfig(), reqVO.getTopicGroups(), reqVO.getRegion(), reqVO.getSchedule(),
                reqVO.getWakeUpCdcuRecord(), reqVO.getComment(), operator);
        def.setCurrentVersion(nextVersion);
        def.setUpdater(operator);
        triggerDefMapper.updateById(def);
        return data;
    }

    public TriggerDefVersionDO updateDefVersion(Long id, TriggerDefVersionUpdateReqVO reqVO) {
        TriggerDefVersionDO data = requireDefVersion(id);
        if (TriggerDefVersionStatus.EFFECTIVE.equals(data.getStatus())) {
            throw invalidParamException("已生效的规则版本不允许修改");
        }
        setIfNotNull(data::setStatus, reqVO.getStatus());
        setIfNotNull(data::setConditions, reqVO.getConditions());
        setIfNotNull(data::setDataCollection, reqVO.getDataCollection());
        setIfNotNull(data::setUploadPolicy, reqVO.getUploadPolicy());
        setIfNotNull(data::setLogConfig, reqVO.getLogConfig());
        setIfNotNull(data::setTopicGroups, reqVO.getTopicGroups());
        setIfNotNull(data::setRegion, reqVO.getRegion());
        setIfNotNull(data::setSchedule, reqVO.getSchedule());
        setIfNotNull(data::setWakeUpCdcuRecord, reqVO.getWakeUpCdcuRecord());
        setIfNotNull(data::setComment, reqVO.getComment());
        String operator = operatorResolver.currentOperatorName();
        data.setUpdater(operator);
        triggerDefVersionMapper.updateById(data);
        // 版本状态变更为生效时，同步更新规则主表的 currentActiveVersion
        if (TriggerDefVersionStatus.EFFECTIVE.equals(data.getStatus())) {
            syncCurrentActiveVersion(data.getTriggerId(), data.getVersion(), operator);
        }
        return data;
    }

    private static <T> void setIfNotNull(Consumer<T> setter, T value) {
        if (value != null) {
            setter.accept(value);
        }
    }
    public PageResult<TriggerDefVersionDO> listDefVersions(TriggerDefVersionPageReqVO reqVO) {
        LambdaQueryWrapper<TriggerDefVersionDO> query = Wrappers.lambdaQuery();
        query.eq(StringUtils.hasText(reqVO.getTriggerId()), TriggerDefVersionDO::getTriggerId, reqVO.getTriggerId())
                .eq(reqVO.getVersion() != null, TriggerDefVersionDO::getVersion, reqVO.getVersion())
                .in(!CollectionUtils.isEmpty(reqVO.getStatus()), TriggerDefVersionDO::getStatus, reqVO.getStatus())
                .eq(StringUtils.hasText(reqVO.getCreator()), TriggerDefVersionDO::getCreator, reqVO.getCreator())
                .ge(reqVO.getCreateTimeStart() != null, TriggerDefVersionDO::getCreateTime, reqVO.getCreateTimeStart())
                .le(reqVO.getCreateTimeEnd() != null, TriggerDefVersionDO::getCreateTime, reqVO.getCreateTimeEnd())
                .ne(TriggerDefVersionDO::getDeleted, true)
                .orderByDesc(TriggerDefVersionDO::getTriggerId)
                .orderByDesc(TriggerDefVersionDO::getVersion);
        Page<TriggerDefVersionDO> page = triggerDefVersionMapper.selectPage(
                new Page<>(reqVO.getPageNo(), reqVO.getPageSize()), query);
        return new PageResult<>(page.getRecords(), page.getTotal());
    }

    private TriggerDefVersionDO createDefVersionInternal(String triggerId, Integer version,
                                                         Map<String, Object> conditions,
                                                         Map<String, Object> dataCollection,
                                                         Map<String, Object> uploadPolicy,
                                                         Map<String, Object> logConfig,
                                                         Map<String, Object> topicGroups,
                                                         Map<String, Object> region,
                                                         Map<String, Object> schedule,
                                                         Boolean wakeUpCdcuRecord,
                                                         String comment, String operator) {
        TriggerDefVersionDO data = TriggerDefVersionDO.builder()
                .triggerId(triggerId)
                .version(version)
                .conditions(conditions)
                .dataCollection(dataCollection)
                .uploadPolicy(uploadPolicy)
                .logConfig(logConfig)
                .topicGroups(topicGroups)
                .region(region)
                .schedule(schedule)
                .wakeUpCdcuRecord(wakeUpCdcuRecord)
                .comment(comment)
                .status(TriggerDefVersionStatus.DRAFT)
                .creator(operator)
                .updater(operator)
                .tenantId(TriggerConstants.DEFAULT_TENANT_ID)
                .deleted(false)
                .build();
        triggerDefVersionMapper.insert(data);
        return data;
    }

    private TriggerDefVersionDO requireDefVersion(String triggerId, Integer version) {
        TriggerDefVersionDO data = triggerDefVersionMapper.selectOne(Wrappers.<TriggerDefVersionDO>lambdaQuery()
                .eq(TriggerDefVersionDO::getTriggerId, triggerId)
                .eq(TriggerDefVersionDO::getVersion, version)
                .ne(TriggerDefVersionDO::getDeleted, true));
        if (data == null) {
            throw new IllegalArgumentException("trigger def version not found: " + triggerId + "@v" + version);
        }
        return data;
    }

    private TriggerDefVersionDO requireDefVersion(Long id) {
        TriggerDefVersionDO data = triggerDefVersionMapper.selectOne(Wrappers.<TriggerDefVersionDO>lambdaQuery()
                .eq(TriggerDefVersionDO::getId, id)
                .ne(TriggerDefVersionDO::getDeleted, true));
        if (data == null) {
            throw new IllegalArgumentException("trigger def version not found: id=" + id);
        }
        return data;
    }

    private Integer nextDefVersion(String triggerId) {
        TriggerDefVersionDO last = triggerDefVersionMapper.selectOne(Wrappers.<TriggerDefVersionDO>lambdaQuery()
                .eq(TriggerDefVersionDO::getTriggerId, triggerId)
                .ne(TriggerDefVersionDO::getDeleted, true)
                .orderByDesc(TriggerDefVersionDO::getVersion)
                .last("limit 1"));
        return last == null ? 1 : last.getVersion() + 1;
    }

    /**
     * 同步规则主表的 currentActiveVersion：版本生效时更新为最大生效版本号。
     */
    private void syncCurrentActiveVersion(String triggerId, Integer version, String operator) {
        TriggerDefDO def = selectTriggerDef(triggerId);
        if (def == null) {
            return;
        }
        Integer currentActive = def.getCurrentActiveVersion();
        if (currentActive == null || version > currentActive) {
            def.setCurrentActiveVersion(version);
            def.setUpdater(operator);
            triggerDefMapper.updateById(def);
        }
    }

    private TriggerDefDO buildTriggerDef(TriggerDefReqVO reqVO) {
        return TriggerDefDO.builder()
                .triggerId(reqVO.getTriggerId())
                .name(reqVO.getName())
                .description(reqVO.getDescription())
                .triggerType(reqVO.getTriggerType())
                .enabled(reqVO.getEnabled())
                .priority(reqVO.getPriority() != null ? reqVO.getPriority().getCode() : null)
                .ownerTeam(reqVO.getOwnerTeam())
                .tenantId(TriggerConstants.DEFAULT_TENANT_ID)
                .deleted(false)
                .build();
    }

    private TriggerDefDO selectTriggerDef(String triggerId) {
        return triggerDefMapper.selectOne(Wrappers.<TriggerDefDO>lambdaQuery()
                .eq(TriggerDefDO::getTriggerId, triggerId)
                .ne(TriggerDefDO::getDeleted, true));
    }

    private TriggerDefDO selectTriggerDefIncludeDeleted(String triggerId) {
        return triggerDefMapper.selectOne(Wrappers.<TriggerDefDO>lambdaQuery()
                .eq(TriggerDefDO::getTriggerId, triggerId)
                .last("limit 1"));
    }

    private void validateTriggerDefUnique(String triggerId, String name) {
        if (selectTriggerDef(triggerId) != null) {
            throw invalidParamException("Trigger 定义 ID 已存在: {}", triggerId);
        }
        if (StringUtils.hasText(name)) {
            TriggerDefDO exists = triggerDefMapper.selectOne(Wrappers.<TriggerDefDO>lambdaQuery()
                    .eq(TriggerDefDO::getName, name)
                    .ne(TriggerDefDO::getDeleted, true)
                    .last("limit 1"));
            if (exists != null) {
                throw invalidParamException("Trigger 定义名称已存在: {}", name);
            }
        }
    }

    private TriggerDefDO requireTriggerDef(String triggerId) {
        TriggerDefDO data = selectTriggerDef(triggerId);
        if (data == null) {
            throw new IllegalArgumentException("trigger definition not found: " + triggerId);
        }
        return data;
    }

    private TriggerConfigDO selectTriggerConfig(String configId) {
        return triggerConfigMapper.selectOne(Wrappers.<TriggerConfigDO>lambdaQuery()
                .eq(TriggerConfigDO::getConfigId, configId)
                .ne(TriggerConfigDO::getDeleted, true));
    }

    private TriggerSoftwareVersionCompareOperator defaultSoftwareVersionCompareOperator(
            TriggerSoftwareVersionCompareOperator compareOperator) {
        return compareOperator != null
                ? compareOperator
                : TriggerSoftwareVersionCompareOperator.GREATER_THAN;
    }

    /**
     * 配置 ID 由后端自动生成，规则：cfg_{车型}_prod；与软件版本无关，软件版本仅是配置属性，发布时才被读取。
     */
    private String generateConfigId(String vehicleType) {
        return "cfg_" + vehicleType + "_prod";
    }

    private void validateTriggerConfigUnique(String configId, String configName, String vehicleType, TriggerSoftwareVersion softwareVersion) {
        if (selectTriggerConfig(configId) != null) {
            throw invalidParamException("Trigger 配置 ID 已存在：{}", configId);
        }
        if (StringUtils.hasText(configName)) {
            TriggerConfigDO exists = triggerConfigMapper.selectOne(Wrappers.<TriggerConfigDO>lambdaQuery()
                    .eq(TriggerConfigDO::getConfigName, configName)
                    .ne(TriggerConfigDO::getDeleted, true)
                    .last("limit 1"));
            if (exists != null) {
                throw invalidParamException("Trigger 配置名称已存在：{}", configName);
            }
        }
        validateConfigVehicleTypeUnique(vehicleType, softwareVersion, null);
    }

    /**
     * 校验车型 + 软件版本唯一：一个 vehicleType + softwareVersion 组合只允许存在一个未删除的 Trigger 配置。
     *
     * @param vehicleType     车型标识
     * @param softwareVersion 软件版本
     * @param excludeId       需排除的配置主键 ID（更新场景下为自身主键）
     */
    private void validateConfigVehicleTypeUnique(String vehicleType, TriggerSoftwareVersion softwareVersion, Long excludeId) {
        if (!StringUtils.hasText(vehicleType)) {
            return;
        }
        TriggerSoftwareVersion effectiveVersion = softwareVersion != null ? softwareVersion : TriggerSoftwareVersion.RD_AND_STABLE;
        TriggerConfigDO exists = triggerConfigMapper.selectOne(Wrappers.<TriggerConfigDO>lambdaQuery()
                .eq(TriggerConfigDO::getVehicleType, vehicleType)
                .eq(TriggerConfigDO::getSoftwareVersion, effectiveVersion)
                .ne(excludeId != null, TriggerConfigDO::getId, excludeId)
                .ne(TriggerConfigDO::getDeleted, true)
                .last("limit 1"));
        if (exists != null) {
            throw invalidParamException("车型 + 软件版本已存在 Trigger 配置：vehicleType={}, softwareVersion={}, configId={}",
                    vehicleType, effectiveVersion.getCode(), exists.getConfigId());
        }
    }

    /**
     * 按 configId 查找配置主表记录（未删除），不存在时返回 null。
     * 发布流程用它读取配置当前最新的软件版本要求，缺失时不做版本校验。
     */
    public TriggerConfigDO findTriggerConfig(String configId) {
        return selectTriggerConfig(configId);
    }

    private TriggerConfigDO requireTriggerConfig(String configId) {
        TriggerConfigDO data = selectTriggerConfig(configId);
        if (data == null) {
            throw new IllegalArgumentException("trigger config not found: " + configId);
        }
        return data;
    }

    /**
     * 发布流程需要按 configId+version 定位版本，开放给 Release 域使用。
     */
    public TriggerConfigVersionDO requireConfigVersion(String configId, Integer version) {
        TriggerConfigVersionDO data = findConfigVersion(configId, version);
        if (data == null) {
            throw new IllegalArgumentException("trigger config version not found: " + configId + "/" + version);
        }
        return data;
    }

    /**
     * 按 configId+version 查找配置版本，不存在时返回 null，供回滚等需要跳过缺失车辆的场景使用。
     */
    public TriggerConfigVersionDO findConfigVersion(String configId, Integer version) {
        if (!StringUtils.hasText(configId) || version == null) {
            return null;
        }
        return triggerConfigVersionMapper.selectOne(Wrappers.<TriggerConfigVersionDO>lambdaQuery()
                .eq(TriggerConfigVersionDO::getConfigId, configId)
                .eq(TriggerConfigVersionDO::getVersion, version)
                .ne(TriggerConfigVersionDO::getDeleted, true));
    }

    private TriggerConfigVersionDO requireConfigVersion(Long id) {
        TriggerConfigVersionDO data = triggerConfigVersionMapper.selectOne(Wrappers.<TriggerConfigVersionDO>lambdaQuery()
                .eq(TriggerConfigVersionDO::getId, id)
                .ne(TriggerConfigVersionDO::getDeleted, true));
        if (data == null) {
            throw new IllegalArgumentException("trigger config version not found: id=" + id);
        }
        return data;
    }

    private Integer nextVersion(String configId) {
        TriggerConfigVersionDO last = triggerConfigVersionMapper.selectOne(Wrappers.<TriggerConfigVersionDO>lambdaQuery()
                .eq(TriggerConfigVersionDO::getConfigId, configId)
                .ne(TriggerConfigVersionDO::getDeleted, true)
                .orderByDesc(TriggerConfigVersionDO::getVersion)
                .last("limit 1"));
        return last == null ? 1 : last.getVersion() + 1;
    }

    /**
     * 配置 JSON 的规范化序列化：checksum 计算与 config/push 下发共用同一字符串，
     * 保证车端拿到的 full_config 字符串与校验和计算的字符串逐字节一致。
     */
    public String writeConfigJson(Map<String, Object> configJson) {
        try {
            return OBJECT_MAPPER.writeValueAsString(configJson);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("failed to serialize trigger config json", e);
        }
    }

    /**
     * checksum 直接基于 DB 存储的 config_json 计算并回写，
     * 保证与后续从库内查出的内容重算结果、以及 config/push 下发字符串始终一致。
     */
    private void syncChecksumFromStored(TriggerConfigVersionDO data) {
        TriggerConfigVersionDO stored = triggerConfigVersionMapper.selectById(data.getId());
        data.setChecksum(checksum(stored.getConfigJson()));
        triggerConfigVersionMapper.updateById(data);
    }


    private String checksum(Map<String, Object> configJson) {
        try {
            byte[] bytes = writeConfigJson(configJson).getBytes(StandardCharsets.UTF_8);
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hashed = digest.digest(bytes);
            StringBuilder builder = new StringBuilder("sha256:");
            for (byte b : hashed) {
                builder.append(String.format("%02x", b));
            }
            return builder.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("failed to calculate trigger config checksum", e);
        }
    }
}
