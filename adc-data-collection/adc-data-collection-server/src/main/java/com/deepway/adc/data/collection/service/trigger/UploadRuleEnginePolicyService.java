package com.deepway.adc.data.collection.service.trigger;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.UploadRuleDefaultsVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.UploadRuleEffectivePolicyVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.UploadRuleItemVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.UploadRuleLimitVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.UploadRuleScheduleVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.UploadRuleSoftwareVersionVO;
import com.deepway.adc.data.collection.dal.dataobject.trigger.UploadRuleEngineDO;
import com.deepway.adc.data.collection.dal.dataobject.trigger.UploadRuleEngineRuleDO;
import com.deepway.adc.data.collection.dal.dataobject.trigger.UploadRuleQuotaUsageDO;
import com.deepway.adc.data.collection.dal.postgresql.trigger.UploadRuleEngineMapper;
import com.deepway.adc.data.collection.dal.postgresql.trigger.UploadRuleEngineRuleMapper;
import com.deepway.adc.data.collection.dal.postgresql.trigger.UploadRuleQuotaUsageMapper;
import com.deepway.adc.data.collection.enums.trigger.TriggerSoftwareVersion;
import com.deepway.adc.data.collection.enums.trigger.TriggerSoftwareVersionCompareOperator;
import com.deepway.adc.data.collection.enums.trigger.UploadRuleLimitAction;
import com.deepway.adc.data.collection.enums.trigger.UploadRuleLimitConditionType;
import com.deepway.adc.data.collection.enums.trigger.UploadRuleLimitLogic;
import com.deepway.adc.data.collection.enums.trigger.UploadRuleLimitPeriod;
import com.deepway.adc.data.collection.enums.trigger.UploadRuleOverrideMode;
import com.deepway.adc.data.collection.enums.trigger.TriggerConstants;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.CollectionUtils;
import org.springframework.util.StringUtils;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;

import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.compareSoftwareVersions;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.normalizeSoftwareVersion;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.toLong;

/**
 * 上传规则引擎的事件上报生效链路：匹配引擎 → 命中规则行 → 与 defaults 合成生效策略，以及配额的判定与累加。
 * <p>
 * 匹配按三段漏斗执行，先用索引把候选砍到个位数再到内存算：
 * <ol>
 *     <li>规则子表按 trigger_id 反查引用该规则的引擎（拆子表的根本收益，一趟同时取回覆盖配置）；</li>
 *     <li>主表按 enabled + {@code vehicle_types @> to_jsonb(array[?])} 收敛，走 GIN 索引；</li>
 *     <li>Java 侧算软件版本区间与生效周期——分段数字比较与日期比较 SQL 表达不了也索引不了，此时候选已很少。</li>
 * </ol>
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class UploadRuleEnginePolicyService {

    /**
     * 内置默认策略的必要数据源白名单：未命中任何引擎时只回传车身数据与前视视频。
     * 同时也是超限降级（degrade）保留的文件范围。取值必须与车端上报的 file.sensor_modules 对齐。
     */
    private static final List<String> NECESSARY_SENSORS = List.of("vehicle_body", "front_camera");

    private static final long BYTES_PER_GB = 1024L * 1024L * 1024L;

    private final UploadRuleEngineMapper uploadRuleEngineMapper;
    private final UploadRuleEngineRuleMapper uploadRuleEngineRuleMapper;
    private final UploadRuleQuotaUsageMapper uploadRuleQuotaUsageMapper;
    private final TriggerOperatorResolver operatorResolver;

    // ==================== 匹配与合成 ====================

    /**
     * 匹配事件应适用的生效策略。
     *
     * @param at 判定基准时间，传事件的 triggerTime（业务时间），使补传与首次上报落在同一周期口径上
     * @return 永不为 null：未命中时返回内置默认策略（只回传必要数据源文件）
     */
    public UploadRuleEffectivePolicyVO resolvePolicy(String triggerId, String vehicleType, Map<String, Object> softwareVersions, LocalDateTime at) {
        try {
            LocalDateTime time = at == null ? LocalDateTime.now() : at;
            UploadRuleEffectivePolicyVO policy = matchPolicy(triggerId, vehicleType, softwareVersions, time);
            if (policy == null) {
                return systemDefaultPolicy();
            }
            return policy;
        } catch (Exception e) {
            log.error("resolvePolicy,规则引擎执行异常回落到默认策略,triggerId={},vehicleType={}", triggerId, vehicleType, e);
            return systemDefaultPolicy();
        }
    }

    /**
     * 三段漏斗 + 合成，返回当前时刻真正适用的那台引擎的生效策略；无引擎适用时返回 null。
     * <p>
     * 保存时已硬阻断冲突，正常配置下不会多命中；仍做多命中告警是因为存量数据与并发写入无法由应用层校验兜住。
     */
    private UploadRuleEffectivePolicyVO matchPolicy(String triggerId, String vehicleType,
                                                    Map<String, Object> softwareVersions, LocalDateTime at) {
        if (!StringUtils.hasText(triggerId) || !StringUtils.hasText(vehicleType)) {
            // 车型来自心跳快照，新车首次上报可能还没入库；此时无法证明车辆适用哪个引擎，统一落默认策略
            log.info("matchPolicy,缺规则ID或车型跳过引擎匹配,triggerId={},vehicleType={}", triggerId, vehicleType);
            return null;
        }
        // 第一刀：按 trigger_id 反查引用该规则的引擎
        List<UploadRuleEngineRuleDO> ruleRows = uploadRuleEngineRuleMapper.selectList(Wrappers.<UploadRuleEngineRuleDO>lambdaQuery()
                .eq(UploadRuleEngineRuleDO::getTriggerId, triggerId)
                .orderByAsc(UploadRuleEngineRuleDO::getEngineId));
        if (ruleRows.isEmpty()) {
            log.info("matchPolicy,第一刀:无引擎引用该triggerId,triggerId={}", triggerId);
            return null;
        }
        Map<Long, UploadRuleItemVO.Override> overridesByEngineId = new LinkedHashMap<>();
        for (UploadRuleEngineRuleDO row : ruleRows) {
            overridesByEngineId.putIfAbsent(row.getEngineId(), row.getOvr());
        }
        log.info("matchPolicy,第一刀:按triggerId查到引用引擎,triggerId={},engineIds={}", triggerId, overridesByEngineId.keySet());
        // 第二刀：启用状态 + 车型包含收敛。
        List<UploadRuleEngineDO> ruleEngineDOS = uploadRuleEngineMapper.selectList(Wrappers.<UploadRuleEngineDO>lambdaQuery()
                .in(UploadRuleEngineDO::getId, overridesByEngineId.keySet())
                .eq(UploadRuleEngineDO::getEnabled, true)
                .apply("vehicle_types @> to_jsonb(array[{0}])", vehicleType)
                .orderByAsc(UploadRuleEngineDO::getId));
        log.info("matchPolicy,第二刀:启用+车型过滤后,triggerId={},vehicleType={},剩余engineIds={},过滤前engineIds={}",
                triggerId, vehicleType,
                ruleEngineDOS.stream().map(UploadRuleEngineDO::getId).toList(), overridesByEngineId.keySet());
        // 第三刀：生效周期 + 软件版本逐条判定，按 ID 升序取第一个真正适用的
        List<UploadRuleEffectivePolicyVO> applied = new ArrayList<>();
        for (UploadRuleEngineDO engine : ruleEngineDOS) {
            UploadRuleItemVO.Override ovr = overridesByEngineId.get(engine.getId());
            // 生效周期只依赖 defaults + ovr.sch，在完整合成前就能判定，过期的引擎直接跳过不再走后续逻辑
            UploadRuleScheduleVO effectiveSchedule = resolveEffectiveSchedule(engine, ovr);
            if (!scheduleActive(effectiveSchedule, at)) {
                log.info("matchPolicy,第三刀:引擎未在生效周期内跳过,engineId={},schedule={},at={}", engine.getId(), effectiveSchedule, at);
                continue;
            }
            if (!softwareVersionMatched(engine.getSoftwareVersion(), softwareVersions)) {
                log.info("matchPolicy,第三刀:软件版本不匹配跳过,engineId={},softwareVersion={},vehicleVersions={}",
                        engine.getId(), engine.getSoftwareVersion(), softwareVersions);
                continue;
            }
            log.info("matchPolicy,第三刀:引擎命中,engineId={},engineName={}", engine.getId(), engine.getName());
            applied.add(compose(engine, ovr));
        }
        if (applied.size() > 1) {
            log.warn("matchPolicy,多个引擎同时命中按ID最小取第一个(保存时已硬阻断冲突,出现即存量配置重叠或并发写入),triggerId={},vehicleType={},engineIds={}",
                    triggerId, vehicleType, applied.stream().map(UploadRuleEffectivePolicyVO::getEngineId).toList());
        }
        return applied.isEmpty() ? null : applied.get(0);
    }

    /**
     * 规则级生效周期优先：sch 段为 custom 且 schedule 非空时取规则配置，否则回落引擎默认周期。
     * <p>
     * 与 {@link #applyScheduleOverride} 口径保持一致，确保 matchPolicy 的预筛与 compose 的合成结果一致，
     * 避免对已过期的引擎再走软件版本判定与完整合成。
     */
    private UploadRuleScheduleVO resolveEffectiveSchedule(UploadRuleEngineDO engine, UploadRuleItemVO.Override ovr) {
        UploadRuleItemVO.ScheduleOverride sch = ovr == null ? null : ovr.getSch();
        if (isCustom(sch == null ? null : sch.getMode()) && sch.getSchedule() != null) {
            return sch.getSchedule();
        }
        return engine.getDefaults() == null ? null : engine.getDefaults().getSchedule();
    }

    /**
     * 车辆软件版本是否落在引擎配置的区间内：任一模块版本满足即命中，与 Trigger 配置下发同口径。
     * <p>
     * 比配置下发多一个 maxVersion 上界，且按「不含上界」实现，即 {@code [version, maxVersion)}。
     */
    private boolean softwareVersionMatched(UploadRuleSoftwareVersionVO range, Map<String, Object> vehicleVersions) {
        if (range == null) {
            return true;
        }
        boolean hasLowerBound = StringUtils.hasText(range.getVersion());
        boolean hasUpperBound = StringUtils.hasText(range.getMaxVersion());
        if (!hasLowerBound && !hasUpperBound) {
            return true;
        }
        if (CollectionUtils.isEmpty(vehicleVersions)) {
            return false;
        }
        // 版本类型为空时按最宽口径（RD+STABLE 通用）判定
        TriggerSoftwareVersion type = range.getSoftwareVersionType();
        TriggerSoftwareVersionCompareOperator operator = range.getOperator();
        String lower = normalizeSoftwareVersion(range.getVersion());
        String upper = normalizeSoftwareVersion(range.getMaxVersion());
        for (Object value : vehicleVersions.values()) {
            if (value == null) {
                continue;
            }
            String vehicleVersion = normalizeSoftwareVersion(value.toString());
            if (!type.matches(value.toString())) {
                continue;
            }
            if (hasLowerBound && !operator.matches(compareSoftwareVersions(vehicleVersion, lower))) {
                continue;
            }
            if (hasUpperBound && compareSoftwareVersions(vehicleVersion, upper) >= 0) {
                continue;
            }
            return true;
        }
        return false;
    }

    /**
     * 生效周期判定：起止任一留空表示该侧不限，日期按「整天」取闭区间，即 end 当天仍然生效。
     * 无法解析的日期同样按不限处理，宁可不限制也不要把整条规则误判为失效。
     */
    private boolean scheduleActive(UploadRuleScheduleVO schedule, LocalDateTime at) {
        if (schedule == null) {
            return true;
        }
        LocalDate begin = parseDay(schedule.getStart());
        LocalDate end = parseDay(schedule.getEnd());
        LocalDate today = at.toLocalDate();
        return (begin == null || !today.isBefore(begin)) && (end == null || !today.isAfter(end));
    }

    private LocalDate parseDay(String date) {
        if (!StringUtils.hasText(date)) {
            return null;
        }
        try {
            return LocalDate.parse(date.trim(), DateTimeFormatter.ISO_LOCAL_DATE);
        } catch (RuntimeException e) {
            log.warn("parseDay,生效周期日期无法解析按不限处理,date={},期望 yyyy-MM-dd", date);
            return null;
        }
    }

    /**
     * 引擎全局默认配置与单条规则的 section 覆盖合成生效策略。
     * <p>
     * 每个 section 独立选择：mode=custom 且自定义内容非空才覆盖，否则回落引擎默认配置；
     * 因此「只覆盖传感器、其余跟随全局」是常态配置。
     */
    private UploadRuleEffectivePolicyVO compose(UploadRuleEngineDO engine, UploadRuleItemVO.Override ovr) {
        UploadRuleDefaultsVO defaults = engine.getDefaults();
        UploadRuleEffectivePolicyVO.UploadRuleEffectivePolicyVOBuilder builder = UploadRuleEffectivePolicyVO.builder()
                .matched(true)
                .engineId(engine.getId())
                .engineName(engine.getName());
        // 设置默认全局策略
        if (defaults != null) {
            builder.sensors(defaults.getSensors())
                    .limits(defaults.getLimits())
                    .schedule(defaults.getSchedule())
                    .topicBlacklist(defaults.getTopicBlacklist())
                    .uploadFile(defaults.getUploadFile())
                    .recordEvent(defaults.getRecordEvent())
                    .createPingcode(defaults.getCreatePingcode());
        }
        // 设置自定义的上传策略
        if (ovr != null) {
            applySensorOverride(builder, ovr.getSen());
            applyLimitOverride(builder, ovr.getLim());
            applyScheduleOverride(builder, ovr.getSch());
            applyExtOverride(builder, ovr.getExt());
        }
        return builder.build();
    }

    private void applySensorOverride(UploadRuleEffectivePolicyVO.UploadRuleEffectivePolicyVOBuilder builder,
                                     UploadRuleItemVO.SensorOverride sen) {
        if (sen == null) {
            return;
        }
        // mode != custom 或自定义数据源为空，回落引擎默认配置，不覆盖
        if (!isCustom(sen.getMode()) || CollectionUtils.isEmpty(sen.getSensors())) {
            return;
        }
        builder.sensors(sen.getSensors());
    }

    private void applyLimitOverride(UploadRuleEffectivePolicyVO.UploadRuleEffectivePolicyVOBuilder builder,
                                    UploadRuleItemVO.LimitOverride lim) {
        if (!isCustom(lim == null ? null : lim.getMode()) || CollectionUtils.isEmpty(lim.getLimits())) {
            return;
        }
        builder.limits(lim.getLimits());
    }

    private void applyScheduleOverride(UploadRuleEffectivePolicyVO.UploadRuleEffectivePolicyVOBuilder builder,
                                       UploadRuleItemVO.ScheduleOverride sch) {
        if (!isCustom(sch == null ? null : sch.getMode()) || sch.getSchedule() == null) {
            return;
        }
        builder.schedule(sch.getSchedule());
    }

    /**
     * 其他配置段按字段逐个覆盖：自定义里仍为 null 的字段保留全局值，避免「改一个开关要重填整段」。
     */
    private void applyExtOverride(UploadRuleEffectivePolicyVO.UploadRuleEffectivePolicyVOBuilder builder,
                                  UploadRuleItemVO.ExtOverride ext) {
        if (!isCustom(ext == null ? null : ext.getMode())) {
            return;
        }
        if (StringUtils.hasText(ext.getTopicBlacklist())) {
            builder.topicBlacklist(ext.getTopicBlacklist());
        }
        if (ext.getUploadFile() != null) {
            builder.uploadFile(ext.getUploadFile());
        }
        if (ext.getRecordEvent() != null) {
            builder.recordEvent(ext.getRecordEvent());
        }
        if (ext.getCreatePingcode() != null) {
            builder.createPingcode(ext.getCreatePingcode());
        }
    }

    private boolean isCustom(UploadRuleOverrideMode mode) {
        return UploadRuleOverrideMode.CUSTOM == mode;
    }

    /**
     * 内置默认策略（需求上的「默认设置」）：未命中任何引擎时只回传必要数据源文件，次数与大小不限。
     */
    private UploadRuleEffectivePolicyVO systemDefaultPolicy() {
        return UploadRuleEffectivePolicyVO.builder()
                .matched(false)
                .sensors(NECESSARY_SENSORS)
                .uploadFile(true)
                .recordEvent(true)
                .createPingcode(true)
                .build();
    }

    /**
     * 超限降级时保留的必要数据源，供上传决策按白名单裁剪文件。
     */
    public List<String> necessarySensors() {
        return NECESSARY_SENSORS;
    }

    // ==================== 配额 ====================

    /**
     * 上传限制判定结果。
     *
     * @param action 超限时的处理方式，null 表示未超限；多条限制同时命中时 reject 优先于 degrade
     * @param reason 超限原因，用于事件历史与日志
     * @param engineId 命中引擎 ID，供 increaseUsage 写用量行时使用
     * @param triggerId 规则 ID，供 increaseUsage 写用量行时使用
     * @param limits 本次生效的限制项列表，供 increaseUsage 逐条 upsert 时使用
     */
    public record QuotaCheck(UploadRuleLimitAction action, String reason,
                              Long engineId, String triggerId,
                              List<UploadRuleLimitVO> limits) {

        private static final QuotaCheck UNLIMITED_RESULT = new QuotaCheck(null, null, null, null, List.of());

        boolean exceeded() {
            return action != null;
        }
    }

    /**
     * 纯判定，不写库：读当前用量并与上限比较，返回是否超限及原因。
     * <p>
     * 判定与写入分离：checkQuota 只读，increaseUsage 负责写，两者共用同一时刻保证周期口径一致。
     *
     * @param incomingSize 本次拟回传的数据量（字节），仅用于带大小上限的限制项
     */
    public QuotaCheck checkQuota(UploadRuleEffectivePolicyVO policy, String triggerId, LocalDateTime at, long incomingSize) {
        if (policy == null || policy.getEngineId() == null || CollectionUtils.isEmpty(policy.getLimits())) {
            return QuotaCheck.UNLIMITED_RESULT;
        }
        LocalDateTime time = at == null ? LocalDateTime.now() : at;
        for (UploadRuleLimitVO limit : policy.getLimits()) {
            UploadRuleQuotaUsageDO usage = uploadRuleQuotaUsageMapper.selectOne(
                    Wrappers.<UploadRuleQuotaUsageDO>lambdaQuery()
                            .eq(UploadRuleQuotaUsageDO::getEngineId, policy.getEngineId())
                            .eq(UploadRuleQuotaUsageDO::getTriggerId, triggerId)
                            .eq(UploadRuleQuotaUsageDO::getPeriod, limit.getPeriod().getCode())
                            .eq(UploadRuleQuotaUsageDO::getPeriodKey, limit.getPeriod().periodKeyOf(time))
                            .last("limit 1"));
            if (usage == null) {
                continue;
            }
            if (isLimitExceeded(limit, usage, incomingSize)) {
                String reason = describeExceed(limit, usage, incomingSize);
                log.info("checkQuota,上传限制超限,engineId={},triggerId={},period={},action={},reason={}",
                        policy.getEngineId(), triggerId, limit.getPeriod(), limit.getOnExceed(), reason);
                return new QuotaCheck(limit.getOnExceed(), reason, policy.getEngineId(), triggerId, policy.getLimits());
            }
        }
        return new QuotaCheck(null, null, policy.getEngineId(), triggerId, policy.getLimits());
    }

    /**
     * 允许回传后逐条 upsert 用量：一条 SQL 同时完成首行插入（含历史回灌）与累加。
     * <p>
     * 与判定同处一个事务，任务创建失败回滚时用量一起回滚，不会白扣额度。
     */
    public void increaseUsage(QuotaCheck check, long uploadedSize) {
        if (check == null || CollectionUtils.isEmpty(check.limits())) {
            return;
        }
        try {
            LocalDateTime time = LocalDateTime.now();
            String operator = operatorResolver.currentOperatorName();
            for (UploadRuleLimitVO limit : check.limits()) {
                if (limit.getPeriod() == null) {
                    continue;
                }
                uploadRuleQuotaUsageMapper.upsertUsage(
                        check.engineId(), check.triggerId(),
                        limit.getPeriod().getCode(), limit.getPeriod().periodKeyOf(time),
                        limit.getPeriod().periodBeginOf(time), limit.getPeriod().periodEndOf(time),
                        TriggerConstants.DEFAULT_TENANT_ID, operator, uploadedSize);
            }
        } catch (Exception e) {
            // 配额用量累加失败不影响上传任务创建，下次上报时会重新触发 upsert
            log.error("increaseUsage,配额用量累加异常,engineId={},triggerId={}", check.engineId(), check.triggerId(), e);
        }
    }

    /**
     * 条件组合逻辑决定「超限」的定义：and 为所有已配置维度都超限，or 为任一维度超限。
     */
    private boolean isLimitExceeded(UploadRuleLimitVO limit, UploadRuleQuotaUsageDO usage, long incomingSize) {
        long usedCount = defaultLong(usage.getUsedCount());
        long usedSize = defaultLong(usage.getUsedSize());
        Long maxCount = maxOf(limit, UploadRuleLimitConditionType.COUNT);
        Long maxSize = maxOf(limit, UploadRuleLimitConditionType.SIZE);
        // 本次事件先按 +1 次计入，避免同一秒连续上报时都按历史用量放行
        boolean countBreach = maxCount != null && usedCount + 1 > maxCount;
        boolean sizeBreach = maxSize != null && usedSize + incomingSize > maxSize;
        if (maxCount == null) {
            return sizeBreach;
        }
        if (maxSize == null) {
            return countBreach;
        }
        return UploadRuleLimitLogic.OR == limit.getLogic() ? countBreach || sizeBreach : countBreach && sizeBreach;
    }

    private String describeExceed(UploadRuleLimitVO limit, UploadRuleQuotaUsageDO usage, long incomingSize) {
        long usedCount = defaultLong(usage.getUsedCount());
        long usedSize = defaultLong(usage.getUsedSize());
        UploadRuleLimitVO.Condition countCond = findMaxCondition(limit, UploadRuleLimitConditionType.COUNT);
        UploadRuleLimitVO.Condition sizeCond = findMaxCondition(limit, UploadRuleLimitConditionType.SIZE);
        boolean countBreach = countCond != null && usedCount + 1 > countCond.getValue();
        boolean sizeBreach = sizeCond != null && usedSize + incomingSize > toBytes(sizeCond);
        String periodDesc = limit.getPeriod() == null ? "" : "当" + limit.getPeriod().getDesc();
        List<String> parts = new ArrayList<>();
        if (countBreach) {
            parts.add("%s上传次数已达上限(%s%s)".formatted(periodDesc, countCond.getValue(),
                    StringUtils.hasText(countCond.getUnit()) ? countCond.getUnit() : "次"));
        }
        if (sizeBreach) {
            parts.add("%s上传数据量已达上限(%s%s)".formatted(periodDesc, sizeCond.getValue(),
                    StringUtils.hasText(sizeCond.getUnit()) ? sizeCond.getUnit() : "GB"));
        }
        return "配额超限, " + String.join(", ", parts);
    }

    /**
     * 取某一维度中值最大的条件对象，单位由条件自带（size 支持 GB/MB/TB，缺省按 GB）。
     */
    private Long maxOf(UploadRuleLimitVO limit, UploadRuleLimitConditionType type) {
        UploadRuleLimitVO.Condition cond = findMaxCondition(limit, type);
        if (cond == null) {
            return null;
        }
        return type == UploadRuleLimitConditionType.SIZE ? toBytes(cond) : cond.getValue();
    }

    /**
     * 取某一维度中值最大的条件对象，用于判定与展示同一个条件，避免展示的条件与实际比较的不一致。
     */
    private UploadRuleLimitVO.Condition findMaxCondition(UploadRuleLimitVO limit, UploadRuleLimitConditionType type) {
        if (CollectionUtils.isEmpty(limit.getConditions())) {
            return null;
        }
        UploadRuleLimitVO.Condition maxCond = null;
        Long maxVal = null;
        for (UploadRuleLimitVO.Condition condition : limit.getConditions()) {
            if (condition == null || condition.getType() != type || condition.getValue() == null) {
                continue;
            }
            long val = type == UploadRuleLimitConditionType.SIZE ? toBytes(condition) : condition.getValue();
            if (maxVal == null || val > maxVal) {
                maxVal = val;
                maxCond = condition;
            }
        }
        return maxCond;
    }

    private long toBytes(UploadRuleLimitVO.Condition condition) {
        // 单位缺省按 GB：配置面只填数字是更常见的用法，按最小可用单位解释容易把额度放大三个量级
        String unit = condition.getUnit() == null ? "GB" : condition.getUnit().trim().toUpperCase(Locale.ROOT);
        long perUnit = switch (unit) {
            case "TB" -> BYTES_PER_GB * 1024L;
            case "MB" -> BYTES_PER_GB / 1024L;
            default -> BYTES_PER_GB;
        };
        return condition.getValue() * perUnit;
    }

    private long defaultLong(Object value) {
        Long parsed = toLong(value);
        return parsed == null ? 0L : parsed;
    }

    // ==================== 配额对账 ====================

    /**
     * 配额对账：从 trigger_upload_file 重新聚合实际用量，覆盖修正漂移的 used_count / used_size。
     * <p>
     * 只处理当前周期的活跃行，历史周期用量不再变动无需对账。
     */
    public int reconcileQuotaUsage() {
        LocalDateTime now = LocalDateTime.now();
        String operator = operatorResolver.currentOperatorName();
        List<UploadRuleQuotaUsageDO> activeRows = uploadRuleQuotaUsageMapper.selectList(
                Wrappers.<UploadRuleQuotaUsageDO>lambdaQuery()
                        .in(UploadRuleQuotaUsageDO::getPeriodKey,
                                UploadRuleLimitPeriod.DAY.periodKeyOf(now),
                                UploadRuleLimitPeriod.WEEK.periodKeyOf(now),
                                UploadRuleLimitPeriod.MONTH.periodKeyOf(now)));
        if (activeRows.isEmpty()) {
            return 0;
        }
        int correctedCount = 0;
        for (UploadRuleQuotaUsageDO row : activeRows) {
            try {
                UploadRuleLimitPeriod period = UploadRuleLimitPeriod.fromCode(row.getPeriod());
                LocalDateTime begin = period.periodBeginOf(now);
                LocalDateTime end = period.periodEndOf(now);
                Map<String, Object> actual = uploadRuleQuotaUsageMapper.selectPeriodUsage(
                        row.getTriggerId(), begin, end, "SKIPPED");
                int actualCount = ((Number) Objects.requireNonNull(actual.get("used_count"))).intValue();
                long actualSize = ((Number) Objects.requireNonNull(actual.get("used_size"))).longValue();
                if (actualCount != row.getUsedCount() || actualSize != row.getUsedSize()) {
                    uploadRuleQuotaUsageMapper.updateActualUsage(row.getId(), actualCount, actualSize, operator);
                    log.info("reconcileQuotaUsage,修正配额漂移,engineId={},triggerId={},period={},periodKey={},"
                                    + "usedCount {}→{}, usedSize {}→{}",
                            row.getEngineId(), row.getTriggerId(), row.getPeriod(), row.getPeriodKey(),
                            row.getUsedCount(), actualCount, row.getUsedSize(), actualSize);
                    correctedCount++;
                }
            } catch (Exception e) {
                log.warn("reconcileQuotaUsage,对账单行失败,engineId={},triggerId={},period={},Exception={}",
                        row.getEngineId(), row.getTriggerId(), row.getPeriod(), e.getMessage(), e);
            }
        }
        return correctedCount;
    }

}
