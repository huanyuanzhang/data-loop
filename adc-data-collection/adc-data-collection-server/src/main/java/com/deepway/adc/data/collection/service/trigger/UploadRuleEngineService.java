package com.deepway.adc.data.collection.service.trigger;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.UploadRuleEngineConflictRespVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.UploadRuleEnginePageReqVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.UploadRuleEngineRespVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.UploadRuleEngineSaveReqVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.UploadRuleItemVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.UploadRuleSoftwareVersionVO;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerDefDO;
import com.deepway.adc.data.collection.dal.dataobject.trigger.UploadRuleEngineDO;
import com.deepway.adc.data.collection.dal.dataobject.trigger.UploadRuleEngineRuleDO;
import com.deepway.adc.data.collection.dal.postgresql.trigger.TriggerDefMapper;
import com.deepway.adc.data.collection.dal.postgresql.trigger.UploadRuleEngineMapper;
import com.deepway.adc.data.collection.dal.postgresql.trigger.UploadRuleEngineRuleMapper;
import com.deepway.adc.data.collection.enums.trigger.TriggerConstants;
import com.deepway.adc.data.collection.enums.trigger.TriggerSoftwareVersion;
import com.deepway.adc.data.collection.enums.trigger.TriggerSoftwareVersionCompareOperator;
import com.deepway.adc.framework.common.pojo.PageResult;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.CollectionUtils;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.compareSoftwareVersions;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.normalizeSoftwareVersion;
import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.invalidParamException;

/**
 * 上传规则引擎域服务：引擎配置的 CRUD 与冲突检测，启用/停用通过更新接口整体保存。
 * 本域不做逻辑删除，所有删除均为物理删除。
 * <p>
 * 引擎为「车型 + 软件版本范围 + 规则集合」维度的上传策略容器，全局默认配置可被单条规则按 section 覆盖。
 * 主表存元数据与全局默认配置，规则明细拆到子表 trigger_upload_rule_engine_rule（一行一条「引擎 × 规则」关联），
 * 更新时按 triggerId 差异写入而非清空重建。
 * 事件上报时的匹配链路（引擎匹配 → 规则命中 → 策略合成 → 配额判定）在 {@link UploadRuleEnginePolicyService}，
 * 本类承载管理面能力，并在保存时硬阻断适用范围重叠的引擎——运行时无法裁决多命中，只能从源头保证唯一匹配。
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class UploadRuleEngineService {

    private final UploadRuleEngineMapper uploadRuleEngineMapper;
    private final UploadRuleEngineRuleMapper uploadRuleEngineRuleMapper;
    private final TriggerDefMapper triggerDefMapper;
    private final TriggerOperatorResolver operatorResolver;

    public PageResult<UploadRuleEngineRespVO> listUploadRuleEngines(UploadRuleEnginePageReqVO reqVO) {
        LambdaQueryWrapper<UploadRuleEngineDO> query = Wrappers.lambdaQuery();
        query.like(StringUtils.hasText(reqVO.getName()), UploadRuleEngineDO::getName, reqVO.getName())
                .orderByAsc(UploadRuleEngineDO::getId);
        // 车型过滤：JSONB 数组包含匹配，参数绑定避免注入
        if (StringUtils.hasText(reqVO.getVehicleType())) {
            query.apply("vehicle_types @> to_jsonb(array[{0}])", reqVO.getVehicleType());
        }
        Page<UploadRuleEngineDO> page = uploadRuleEngineMapper.selectPage(new Page<>(reqVO.getPageNo(), reqVO.getPageSize()), query);
        // 规则明细批量读取后按引擎分组，避免逐条引擎查询造成 N+1
        Map<Long, List<UploadRuleItemVO>> rulesByEngineId = loadRules(page.getRecords().stream().map(UploadRuleEngineDO::getId).toList());
        List<UploadRuleEngineRespVO> records = page.getRecords().stream()
                .map(engine -> toRespVO(engine, rulesByEngineId.getOrDefault(engine.getId(), Collections.emptyList())))
                .toList();
        return new PageResult<>(records, page.getTotal());
    }

    public UploadRuleEngineRespVO getUploadRuleEngine(Long id) {
        UploadRuleEngineDO data = requireUploadRuleEngine(id);
        return toRespVO(data, listRules(id));
    }

    @Transactional(rollbackFor = Exception.class)
    public UploadRuleEngineRespVO createUploadRuleEngine(UploadRuleEngineSaveReqVO reqVO) {
        validateForSave(reqVO.getName(), reqVO.getRules(), null);
        String operator = operatorResolver.currentOperatorName();
        UploadRuleEngineDO data = UploadRuleEngineDO.builder()
                .name(reqVO.getName())
                // 不做代码层默认值兜底，enabled 为 null 时不入 INSERT 语句，由数据库列默认值 TRUE 承接
                .enabled(reqVO.getEnabled())
                .vehicleTypes(reqVO.getVehicleTypes())
                .softwareVersion(reqVO.getSoftwareVersion())
                .defaults(reqVO.getDefaults())
                .tenantId(TriggerConstants.DEFAULT_TENANT_ID)
                .creator(operator)
                .updater(operator)
                .build();
        validateNoConflict(data, triggerIds(reqVO.getRules()));
        uploadRuleEngineMapper.insert(data);
        saveRules(data.getId(), reqVO.getRules(), operator);
        log.info("createUploadRuleEngine,创建上传规则引擎,id={},name={},vehicleTypes={},rules={}", data.getId(), data.getName(), data.getVehicleTypes(), sizeOf(reqVO.getRules()));
        return toRespVO(data, listRules(data.getId()));
    }

    /**
     * 部分更新：字段为 null 表示本次不修改，仅覆盖显式传入的字段，必填由前端保证。
     * <p>
     * 规则子表：不传或传空数组表示不动子表，传非空则按 triggerId 差异更新，不先删后建。
     * 校验一律基于合并后的最终配置，故先合并再校验、最后落库。
     */
    @Transactional(rollbackFor = Exception.class)
    public UploadRuleEngineRespVO updateUploadRuleEngine(Long id, UploadRuleEngineSaveReqVO reqVO) {
        UploadRuleEngineDO data = requireUploadRuleEngine(id);
        applyChanges(data, reqVO);
        data.setUpdater(operatorResolver.currentOperatorName());
        // 冲突检测要覆盖「本次没传规则」的情况：只改车型、只翻启用同样会引入或消除冲突
        List<String> effectiveTriggerIds = CollectionUtils.isEmpty(reqVO.getRules())
                ? triggerIds(listRules(id)) : triggerIds(reqVO.getRules());
        validateForSave(data.getName(), reqVO.getRules(), id);
        validateNoConflict(data, effectiveTriggerIds);
        uploadRuleEngineMapper.updateById(data);
        // 显式判空而不依赖 MyBatis-Plus 的 NOT_NULL 字段策略跳过 null，避免全局策略变更后静默写 null 入库
        if (!CollectionUtils.isEmpty(reqVO.getRules())) {
            updateRules(id, reqVO.getRules(), data.getUpdater());
        }
        log.info("updateUploadRuleEngine,更新上传规则引擎,id={},name={},rules={}", data.getId(), data.getName(), sizeOf(reqVO.getRules()));
        return toRespVO(data, listRules(id));
    }

    @Transactional(rollbackFor = Exception.class)
    public void deleteUploadRuleEngine(Long id) {
        requireUploadRuleEngine(id);
        deleteRules(id);
        uploadRuleEngineMapper.deleteById(id);
        log.info("deleteUploadRuleEngine,删除上传规则引擎,id={}", id);
    }

    /**
     * 冲突检测：任意两个启用引擎的适用车型与规则集合同时重叠时视为冲突；
     * 软件版本区间可区分时车端仍能唯一匹配，仅作为提示返回。
     * <p>
     * 比较范围与保存时的硬阻断保持一致（只看启用引擎），否则该接口会报出实际不会生效的冲突。
     */
    public List<UploadRuleEngineConflictRespVO> analyzeConflicts() {
        List<UploadRuleEngineDO> engines = listAllEngines().stream().filter(this::engineEnabled).toList();
        Map<Long, List<UploadRuleItemVO>> rulesByEngineId = loadRules(engines.stream().map(UploadRuleEngineDO::getId).toList());
        List<UploadRuleEngineConflictRespVO> conflicts = new ArrayList<>();
        for (int i = 0; i < engines.size(); i++) {
            for (int j = i + 1; j < engines.size(); j++) {
                UploadRuleEngineDO a = engines.get(i);
                UploadRuleEngineDO b = engines.get(j);
                List<String> vehicleTypeOverlap = intersect(a.getVehicleTypes(), b.getVehicleTypes());
                if (vehicleTypeOverlap.isEmpty()) {
                    continue;
                }
                List<String> ruleOverlap = intersect(triggerIds(rulesByEngineId.get(a.getId())), triggerIds(rulesByEngineId.get(b.getId())));
                if (ruleOverlap.isEmpty()) {
                    continue;
                }
                conflicts.add(UploadRuleEngineConflictRespVO.builder()
                        .engineIds(List.of(a.getId(), b.getId()))
                        .names(List.of(a.getName(), b.getName()))
                        .vehicleTypeOverlap(vehicleTypeOverlap)
                        .ruleOverlap(ruleOverlap)
                        .softwareVersionOverlap(softwareVersionOverlap(a.getSoftwareVersion(), b.getSoftwareVersion()))
                        .build());
            }
        }
        return conflicts;
    }

    // ==================== 内部方法 ====================

    /**
     * 部分更新合并：null 表示本次不修改，只改内存对象不落库，使校验能基于合并后的最终配置执行。
     */
    private void applyChanges(UploadRuleEngineDO data, UploadRuleEngineSaveReqVO reqVO) {
        // 名称用 hasText 而非 != null：空串不参与唯一性校验也不应覆盖已有名称
        if (StringUtils.hasText(reqVO.getName())) {
            data.setName(reqVO.getName());
        }
        if (reqVO.getEnabled() != null) {
            data.setEnabled(reqVO.getEnabled());
        }
        if (reqVO.getVehicleTypes() != null) {
            data.setVehicleTypes(reqVO.getVehicleTypes());
        }
        if (reqVO.getSoftwareVersion() != null) {
            data.setSoftwareVersion(reqVO.getSoftwareVersion());
        }
        if (reqVO.getDefaults() != null) {
            data.setDefaults(reqVO.getDefaults());
        }
    }

    /**
     * 保存前校验：名称全局唯一（本域物理删除，无历史软删记录占名）；本次显式传入的规则要求
     * 同一引擎内 triggerId 不重复且均存在于未删除的 trigger_def，否则按 triggerId 匹配会出现歧义或命中不存在的规则。
     * <p>
     * 规则存在性只校验显式传入的部分：部分更新语义下「只改车型」不该被历史遗留的失效规则卡住，
     * 而指向已删除规则的关联在运行时只是永远匹配不上，不影响其他引擎的正确性。
     *
     * @param name      合并后的引擎名称
     * @param rules     本次显式传入的规则列表，为空表示本次不动规则子表
     * @param excludeId 更新时排除自身 id，创建时传 null
     */
    private void validateForSave(String name, List<UploadRuleItemVO> rules, Long excludeId) {
        if (StringUtils.hasText(name)) {
            UploadRuleEngineDO exists = uploadRuleEngineMapper.selectOne(Wrappers.<UploadRuleEngineDO>lambdaQuery()
                    .eq(UploadRuleEngineDO::getName, name)
                    .ne(excludeId != null, UploadRuleEngineDO::getId, excludeId)
                    .last("limit 1"));
            if (exists != null) {
                throw invalidParamException("上传规则引擎名称已存在：{}", name);
            }
        }
        if (CollectionUtils.isEmpty(rules)) {
            return;
        }
        Set<String> triggerIds = new HashSet<>();
        for (UploadRuleItemVO rule : rules) {
            if (!triggerIds.add(rule.getTriggerId())) {
                throw invalidParamException("规则重复选择：{}", rule.getTriggerId());
            }
        }
        validateTriggerIdsExist(triggerIds);
    }

    /**
     * 保存时硬阻断冲突：与已有引擎同时满足「车型有交集、规则有交集、软件版本区间有重叠」即拒绝保存。
     * <p>
     * 一个 trigger_id 在一辆车上只能应用一台引擎的策略，重叠配置下命中结果取决于引擎 ID 顺序而非配置意图，
     * 属于配置错误而不是可由系统裁决的业务分支，因此在入口拦掉，运行时按 ID 取序仅作存量与并发写入的告警兜底。
     * <p>
     * 只比较双方都处于启用状态的引擎：停用引擎不参与运行时匹配，不该拦停「先停用一方、再调整另一方」的操作路径；
     * 而启用本身走本方法，把冲突引擎重新启用时同样会被拦下。
     *
     * @param candidate           待保存引擎（已合并后的最终配置，创建时 id 为 null）
     * @param candidateTriggerIds 待保存引擎生效的规则集合
     */
    private void validateNoConflict(UploadRuleEngineDO candidate, List<String> candidateTriggerIds) {
        if (!engineEnabled(candidate) || CollectionUtils.isEmpty(candidateTriggerIds)
                || CollectionUtils.isEmpty(candidate.getVehicleTypes())) {
            // 车型为空的引擎不参与运行时匹配（见 UploadRuleEnginePolicyService#matchPolicy），无匹配即无冲突
            return;
        }
        List<UploadRuleEngineDO> others = listAllEngines().stream()
                .filter(engine -> !Objects.equals(engine.getId(), candidate.getId()))
                .filter(this::engineEnabled)
                .toList();
        if (others.isEmpty()) {
            return;
        }
        Map<Long, List<UploadRuleItemVO>> rulesByEngineId = loadRules(others.stream().map(UploadRuleEngineDO::getId).toList());
        for (UploadRuleEngineDO other : others) {
            List<String> vehicleTypeOverlap = intersect(candidate.getVehicleTypes(), other.getVehicleTypes());
            if (vehicleTypeOverlap.isEmpty()) {
                continue;
            }
            List<String> ruleOverlap = intersect(candidateTriggerIds, triggerIds(rulesByEngineId.get(other.getId())));
            if (ruleOverlap.isEmpty()) {
                continue;
            }
            if (!softwareVersionOverlap(candidate.getSoftwareVersion(), other.getSoftwareVersion())) {
                continue;
            }
            throw invalidParamException("与已有上传规则引擎【{}】适用范围冲突：车型【{}】、规则【{}】重叠且软件版本范围有交集，请缩小本次配置的适用范围",
                    other.getName(), String.join(",", vehicleTypeOverlap), String.join(",", ruleOverlap));
        }
    }

    /**
     * 引擎是否参与运行时匹配：创建时未传 enabled 由数据库默认值启用，故 null 视为启用。
     */
    private boolean engineEnabled(UploadRuleEngineDO engine) {
        return !Boolean.FALSE.equals(engine.getEnabled());
    }

    /**
     * 校验 triggerId 均存在于未删除的 trigger_def，收集全部缺失项后一次性抛出，便于前端一次改完。
     */
    private void validateTriggerIdsExist(Set<String> triggerIds) {
        List<TriggerDefDO> defs = triggerDefMapper.selectList(Wrappers.<TriggerDefDO>lambdaQuery()
                .select(TriggerDefDO::getTriggerId)
                .in(TriggerDefDO::getTriggerId, triggerIds)
                .ne(TriggerDefDO::getDeleted, true));
        Set<String> existing = defs.stream().map(TriggerDefDO::getTriggerId).collect(Collectors.toSet());
        List<String> missing = triggerIds.stream()
                .filter(triggerId -> !existing.contains(triggerId))
                .sorted()
                .toList();
        if (!missing.isEmpty()) {
            throw invalidParamException("规则不存在：{}", String.join(",", missing));
        }
    }

    private UploadRuleEngineDO requireUploadRuleEngine(Long id) {
        UploadRuleEngineDO data = uploadRuleEngineMapper.selectById(id);
        if (data == null) {
            throw new IllegalArgumentException("upload rule engine not found: id=" + id);
        }
        return data;
    }

    private List<UploadRuleEngineDO> listAllEngines() {
        return uploadRuleEngineMapper.selectList(Wrappers.<UploadRuleEngineDO>lambdaQuery()
                .orderByAsc(UploadRuleEngineDO::getId));
    }

    private List<String> triggerIds(List<UploadRuleItemVO> rules) {
        if (CollectionUtils.isEmpty(rules)) {
            return Collections.emptyList();
        }
        return rules.stream()
                .map(UploadRuleItemVO::getTriggerId)
                .filter(StringUtils::hasText)
                .distinct()
                .toList();
    }

    /**
     * 按引擎批量读取规则子表并按 engineId 分组，列表页与冲突检测共用。
     */
    private Map<Long, List<UploadRuleItemVO>> loadRules(List<Long> engineIds) {
        if (CollectionUtils.isEmpty(engineIds)) {
            return Collections.emptyMap();
        }
        List<UploadRuleEngineRuleDO> rows = uploadRuleEngineRuleMapper.selectList(Wrappers.<UploadRuleEngineRuleDO>lambdaQuery()
                .in(UploadRuleEngineRuleDO::getEngineId, engineIds)
                .orderByAsc(UploadRuleEngineRuleDO::getId));
        Map<Long, List<UploadRuleItemVO>> grouped = new HashMap<>();
        for (UploadRuleEngineRuleDO row : rows) {
            grouped.computeIfAbsent(row.getEngineId(), key -> new ArrayList<>())
                    .add(UploadRuleItemVO.builder().triggerId(row.getTriggerId()).ovr(row.getOvr()).build());
        }
        return grouped;
    }

    private List<UploadRuleItemVO> listRules(Long engineId) {
        return loadRules(List.of(engineId)).getOrDefault(engineId, Collections.emptyList());
    }

    /**
     * 规则子表按 triggerId 差异更新：已存在的行只改覆盖配置与更新人，行 id、创建人、创建时间保持不变；
     * 新增的 triggerId 插入新行；本次未传的 triggerId 视为已从引擎取消勾选，直接删除。
     */
    private void updateRules(Long engineId, List<UploadRuleItemVO> rules, String operator) {
        Map<String, UploadRuleEngineRuleDO> existingByTriggerId = listRuleRows(engineId).stream()
                .collect(Collectors.toMap(UploadRuleEngineRuleDO::getTriggerId, row -> row));
        Set<String> retainedTriggerIds = new HashSet<>();
        for (UploadRuleItemVO rule : rules) {
            retainedTriggerIds.add(rule.getTriggerId());
            UploadRuleEngineRuleDO existing = existingByTriggerId.get(rule.getTriggerId());
            if (existing == null) {
                insertRule(engineId, rule, operator);
                continue;
            }
            existing.setOvr(rule.getOvr());
            existing.setUpdater(operator);
            uploadRuleEngineRuleMapper.updateById(existing);
        }
        List<Long> removedIds = existingByTriggerId.values().stream()
                .filter(row -> !retainedTriggerIds.contains(row.getTriggerId()))
                .map(UploadRuleEngineRuleDO::getId)
                .toList();
        if (!removedIds.isEmpty()) {
            uploadRuleEngineRuleMapper.delete(Wrappers.<UploadRuleEngineRuleDO>lambdaQuery()
                    .in(UploadRuleEngineRuleDO::getId, removedIds));
        }
    }

    private List<UploadRuleEngineRuleDO> listRuleRows(Long engineId) {
        return uploadRuleEngineRuleMapper.selectList(Wrappers.<UploadRuleEngineRuleDO>lambdaQuery()
                .eq(UploadRuleEngineRuleDO::getEngineId, engineId)
                .orderByAsc(UploadRuleEngineRuleDO::getId));
    }

    private void insertRule(Long engineId, UploadRuleItemVO rule, String operator) {
        uploadRuleEngineRuleMapper.insert(UploadRuleEngineRuleDO.builder()
                .engineId(engineId)
                .triggerId(rule.getTriggerId())
                .ovr(rule.getOvr())
                .tenantId(TriggerConstants.DEFAULT_TENANT_ID)
                .creator(operator)
                .updater(operator)
                .build());
    }

    private void saveRules(Long engineId, List<UploadRuleItemVO> rules, String operator) {
        if (CollectionUtils.isEmpty(rules)) {
            return;
        }
        for (UploadRuleItemVO rule : rules) {
            insertRule(engineId, rule, operator);
        }
    }

    private void deleteRules(Long engineId) {
        uploadRuleEngineRuleMapper.delete(Wrappers.<UploadRuleEngineRuleDO>lambdaQuery()
                .eq(UploadRuleEngineRuleDO::getEngineId, engineId));
    }

    /**
     * 日志用的规则条数，部分更新语义下 rules 可为 null。
     */
    private int sizeOf(List<UploadRuleItemVO> rules) {
        return rules == null ? 0 : rules.size();
    }

    private List<String> intersect(List<String> left, List<String> right) {
        if (CollectionUtils.isEmpty(left) || CollectionUtils.isEmpty(right)) {
            return Collections.emptyList();
        }
        Set<String> rightSet = new HashSet<>(right);
        return left.stream().filter(rightSet::contains).distinct().toList();
    }

    /**
     * 软件版本范围是否重叠：按区间真实相交判定，与运行时匹配同口径。
     * 版本类型（RD/STABLE）后缀无交集时两引擎在车端仍可区分，不算重叠。
     */
    private boolean softwareVersionOverlap(UploadRuleSoftwareVersionVO left, UploadRuleSoftwareVersionVO right) {
        return versionRangeOverlap(rangeOf(left), rangeOf(right));
    }

    private boolean versionRangeOverlap(VersionRange left, VersionRange right) {
        if (Collections.disjoint(left.suffixes(), right.suffixes())) {
            return false;
        }
        return lowerNotAboveUpper(left, right) && lowerNotAboveUpper(right, left);
    }

    /**
     * 左区间下界是否不大于右区间上界：任一侧不限即视为可相交；相等时要求两侧都是闭边界。
     */
    private boolean lowerNotAboveUpper(VersionRange lower, VersionRange upper) {
        if (!StringUtils.hasText(lower.lower()) || !StringUtils.hasText(upper.upper())) {
            return true;
        }
        int compare = compareSoftwareVersions(lower.lower(), upper.upper());
        return compare < 0 || (compare == 0 && lower.lowerInclusive() && upper.upperInclusive());
    }

    /**
     * 把版本配置转成区间：operator 只作用于 version，maxVersion 恒为不含上界；
     * operator 为 &lt; / &lt;= 时 version 也是上界，与 maxVersion 取更严的那个，与运行时判定保持一致。
     */
    private VersionRange rangeOf(UploadRuleSoftwareVersionVO config) {
        if (config == null) {
            // 未配版本范围 = 全版本、全类型生效
            return new VersionRange(null, false, null, false, suffixesOf(TriggerSoftwareVersion.RD_AND_STABLE));
        }
        TriggerSoftwareVersion type = config.getSoftwareVersionType() == null
                ? TriggerSoftwareVersion.RD_AND_STABLE : config.getSoftwareVersionType();
        TriggerSoftwareVersionCompareOperator operator = config.getOperator() == null
                ? TriggerSoftwareVersionCompareOperator.GREATER_THAN_OR_EQUAL : config.getOperator();
        String version = normalizeSoftwareVersion(config.getVersion());
        String lower = null;
        String upper = null;
        boolean lowerInclusive = false;
        boolean upperInclusive = false;
        if (StringUtils.hasText(version)) {
            switch (operator) {
                case GREATER_THAN -> lower = version;
                case GREATER_THAN_OR_EQUAL -> {
                    lower = version;
                    lowerInclusive = true;
                }
                case LESS_THAN -> upper = version;
                case LESS_THAN_OR_EQUAL -> {
                    upper = version;
                    upperInclusive = true;
                }
                case EQUAL -> {
                    lower = version;
                    lowerInclusive = true;
                    upper = version;
                    upperInclusive = true;
                }
            }
        }
        String maxVersion = normalizeSoftwareVersion(config.getMaxVersion());
        if (StringUtils.hasText(maxVersion)
                && (!StringUtils.hasText(upper) || compareSoftwareVersions(maxVersion, upper) <= 0)) {
            upper = maxVersion;
            upperInclusive = false;
        }
        return new VersionRange(lower, lowerInclusive, upper, upperInclusive, suffixesOf(type));
    }

    private Set<String> suffixesOf(TriggerSoftwareVersion type) {
        return Set.of(type.getSuffixes());
    }

    /**
     * 软件版本区间，lower / upper 为 null 表示该侧不限。
     */
    private record VersionRange(String lower, boolean lowerInclusive, String upper, boolean upperInclusive,
                                Set<String> suffixes) {
    }

    private UploadRuleEngineRespVO toRespVO(UploadRuleEngineDO data, List<UploadRuleItemVO> rules) {
        return UploadRuleEngineRespVO.builder()
                .id(data.getId())
                .name(data.getName())
                .enabled(data.getEnabled())
                .vehicleTypes(data.getVehicleTypes())
                .softwareVersion(data.getSoftwareVersion())
                .defaults(data.getDefaults())
                .rules(rules)
                .ruleCount(rules.size())
                .creator(data.getCreator())
                .updater(data.getUpdater())
                .createTime(data.getCreateTime())
                .updateTime(data.getUpdateTime())
                .build();
    }
}
