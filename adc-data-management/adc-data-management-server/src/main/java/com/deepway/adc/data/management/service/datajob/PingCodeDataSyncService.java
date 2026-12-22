package com.deepway.adc.data.management.service.datajob;

import com.deepway.adc.data.management.repository.entity.RtTaskEventsDO;
import com.deepway.adc.data.management.request.PingCodeWebhookReq;
import com.deepway.adc.data.management.framework.pingcode.config.PingCodeProperties;
import com.deepway.adc.data.management.framework.pingcode.core.PingCodeFeignClient;
import com.deepway.adc.data.management.job.params.ComTimeParam;
import com.deepway.adc.data.management.repository.PingCodeCacheRepository;
import com.deepway.adc.data.management.util.PingCodeUtils;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.collections4.CollectionUtils;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import jakarta.annotation.Resource;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.*;
import java.util.stream.Collectors;

/**
 * PingCode 数据同步服务
 */
@Service
@Slf4j
public class PingCodeDataSyncService {

    @Resource
    private PingCodeFeignClient pingCodeFeignClient;
    @Resource
    private PingCodeCacheRepository pingCodeCacheRepository;
    @Resource
    private PingCodeProperties pingCodeProperties;
    @Resource
    private RtTaskEventService rtTaskEventService;

    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper();
    private static final String WORK_ITEM_TYPE_BUG = "bug";
    /** 工作项是否已删除的返回字段（include_deleted=true 时列表会一并返回已删除项） */
    private static final String IS_DELETED_KEY = "is_deleted";

    /**
     * 查询最近一段时间内 chuangjianlaiyuan 为 tui 或 trigger 的工作项，并生成问题记录。
     * 已存在的工作项同样进入处理，用于检测 PingCode 上车号/事件时间的修正。
     * 同步完成后，利用查询结果中非来源的工作项 ID 精确识别被取消的事件，终止其作业链；
     * 再利用 is_deleted 识别已删除的工作项，取消其全部作业链。
     */
    public void syncTuiWorkItems(ComTimeParam param) {
        // 1. 查询 PingCode 工作项，同时收集 tui、非 tui 和已删除的 ID
        List<Map<String, Object>> tuiWorkItems = new ArrayList<>();
        Set<String> nonTuiIds = new HashSet<>();
        Set<String> deletedIds = new HashSet<>();
        fetchWorkItems(param, tuiWorkItems, nonTuiIds, deletedIds);
        log.info("syncTuiWorkItems: 来源工作项 {} 条, 非来源工作项 {} 条, 已删除工作项 {} 条",
                tuiWorkItems.size(), nonTuiIds.size(), deletedIds.size());

        Set<String> currentTuiIds = tuiWorkItems.stream()
                .map(i -> (String) i.get("id")).filter(Objects::nonNull).collect(Collectors.toSet());
        Set<String> existingIds = rtTaskEventService.findExistingPingcodeBugIds(new ArrayList<>(currentTuiIds));
        rtTaskEventService.retryPendingL4DataSync(new ArrayList<>(existingIds));

        for (Map<String, Object> item : tuiWorkItems) {
            String itemId = (String) item.get("id");
            String identifier = (String) item.get("identifier");
            if (!shouldProcessTuiWorkItem(item, existingIds)) {
                continue;
            }
            try {
                PingCodeWebhookReq req = OBJECT_MAPPER.convertValue(item, PingCodeWebhookReq.class);
                rtTaskEventService.savePingCodeWebhook(req);
                log.info("syncTuiWorkItems: 处理问题记录 id={}, identifier={}, isNew={}", itemId, identifier, !existingIds.contains(itemId));
            } catch (Exception e) {
                log.error("syncTuiWorkItems: 处理失败 id={}, e={}", itemId, e.getMessage());
            }
        }

        // 2. 非来源的工作项即为查询范围内来源被取消的精确集合，检查其中是否有已同步事件
        if (!nonTuiIds.isEmpty()) {
            List<RtTaskEventsDO> removedEvents = rtTaskEventService.findSyncedPingCodeEvents().stream()
                    .filter(e -> nonTuiIds.contains(e.getPingcodeBugId()))
                    .collect(Collectors.toList());
            log.info("syncTuiWorkItems: 查询范围内来源被取消的已同步事件 {} 个", removedEvents.size());
            cleanupTuiRemovedEvents(removedEvents);
        }

        // 3. 工作项已删除的事件：终止其作业链，不再下发
        cleanupDeletedEvents(deletedIds);
    }

    /**
     * PingCode 工作项被删除时，终止其对应事件的作业链，不再下发。
     * <p>
     * 列表查询带 include_deleted=true，被删除的工作项会以 is_deleted=1 一并返回，直接据此判定；
     * 工作项删除后其作业链已无意义，因此不论是否已下发过任务，一律取消。
     */
    private void cleanupDeletedEvents(Set<String> deletedIds) {
        if (deletedIds.isEmpty()) {
            return;
        }
        List<RtTaskEventsDO> events = rtTaskEventService.findEventsByBugIds(deletedIds);
        for (RtTaskEventsDO event : events) {
            try {
                rtTaskEventService.cancelDeletedPingCodeEvent(event);
                log.info("cleanupDeletedEvents: 工作项已删除，已停止下发 eventId={}, pingcodeBugId={}",
                        event.getId(), event.getPingcodeBugId());
            } catch (Exception e) {
                log.error("cleanupDeletedEvents: 停止下发失败 eventId={}, e={}", event.getId(), e.getMessage());
            }
        }
    }

    /**
     * 对 tui 被取消的已同步事件终止作业链。
     */
    private void cleanupTuiRemovedEvents(List<RtTaskEventsDO> removedEvents) {
        for (RtTaskEventsDO event : removedEvents) {
            try {
                rtTaskEventService.cancelTuiRemovedEvent(event);
                log.info("cleanupTuiRemovedEvents: tui已取消，已终止作业链 eventId={}, pingcodeBugId={}",
                        event.getId(), event.getPingcodeBugId());
            } catch (Exception e) {
                log.error("cleanupTuiRemovedEvents: 终止失败 eventId={}, e={}", event.getId(), e.getMessage());
            }
        }
    }

    private boolean shouldProcessTuiWorkItem(Map<String, Object> item, Set<String> existingIds) {
        String itemId = (String) item.get("id");
        if (itemId == null || itemId.isEmpty()) {
            log.warn("syncTuiWorkItems: 工作项ID为空，跳过");
            return false;
        }
        String identifier = (String) item.get("identifier");
        if (identifier == null || identifier.isEmpty()) {
            log.warn("syncTuiWorkItems: 工作项标识为空，跳过 id={}", itemId);
            return false;
        }
        String title = (String) item.get("title");
        if (title == null || title.isEmpty()) {
            log.warn("syncTuiWorkItems: 工作项标题为空，跳过 id={}", itemId);
            return false;
        }
        // 已存在记录进入变更检测（车号/时间可能在 PingCode 上被修正），由 savePingCodeWebhook 内部处理
        if (existingIds.contains(itemId)) {
            return true;
        }
        Map<String, Object> properties = (Map<String, Object>) item.get("properties");
        String projectId = (String) ((Map<String, Object>) item.get("project")).get("id");
        String vehiclePropertyKey = resolveVehiclePropertyKey(projectId);
        if (!PingCodeUtils.hasVehicleProperty(properties, vehiclePropertyKey)) {
            log.info("syncTuiWorkItems: 工作项未配置测试车辆，跳过 id={}, identifier={}", itemId, identifier);
            return false;
        }
        return true;
    }

    /**
     * 查询 PingCode 工作项，按 chuangjianlaiyuan 分为来源（tui/trigger）和非来源两组。
     * 已删除的工作项单独归入 deletedIds（不再参与来源分组，避免被当成来源项重建作业链）；
     * 来源工作项加入 tuiWorkItems，非来源工作项的 ID 加入 nonTuiIds。
     */
    private void fetchWorkItems(ComTimeParam param, List<Map<String, Object>> tuiWorkItems,
                                Set<String> nonTuiIds, Set<String> deletedIds) {
        List<String> projectIds = pingCodeProperties.getProjectIds();
        if (projectIds.isEmpty()) {
            log.warn("syncTuiWorkItems: adc.pingcode.project-ids 未配置，跳过");
            return;
        }
        Map<String, LocalDateTime> timeRange = param.getTimeRange();
        long startTs = timeRange.get(ComTimeParam.TIME_RANGE_START).atZone(ZoneId.systemDefault()).toEpochSecond();
        long endTs = timeRange.get(ComTimeParam.TIME_RANGE_END).atZone(ZoneId.systemDefault()).toEpochSecond();
        String createdBetween = startTs + "," + endTs;
        log.info("syncTuiWorkItems: projectIds={}, createdBetween={}", projectIds, createdBetween);

        for (String projectId : projectIds) {
            fetchProjectWorkItems(projectId, createdBetween, tuiWorkItems, nonTuiIds, deletedIds);
        }
    }

    private void fetchProjectWorkItems(String projectId, String createdBetween,
                                       List<Map<String, Object>> tuiWorkItems,
                                       Set<String> nonTuiIds,
                                       Set<String> deletedIds) {
        String tuiId = pingCodeCacheRepository.getChuangjianlaiyuanTuiId(projectId);
        // trigger 开关关闭时，不拉取 trigger 来源的工作项
        String triggerId = pingCodeProperties.isTriggerSyncEnabled()
                ? pingCodeCacheRepository.getChuangjianlaiyuanTriggerId(projectId)
                : null;
        if ((tuiId == null || tuiId.isEmpty()) && (triggerId == null || triggerId.isEmpty())) {
            log.info("syncTuiWorkItems: projectId={} 未获取到 chuangjianlaiyuan 缓存，开始刷新项目缓存", projectId);
            syncChuangjianlaiyuanCache(projectId);
            syncProjectPropertyCache(projectId);
            tuiId = pingCodeCacheRepository.getChuangjianlaiyuanTuiId(projectId);
            triggerId = pingCodeProperties.isTriggerSyncEnabled()
                    ? pingCodeCacheRepository.getChuangjianlaiyuanTriggerId(projectId)
                    : null;
            if ((tuiId == null || tuiId.isEmpty()) && (triggerId == null || triggerId.isEmpty())) {
                log.warn("syncTuiWorkItems: projectId={} 刷新后仍未获取到缓存，跳过", projectId);
                return;
            }
        }
        final String effectiveTriggerId = triggerId;
        log.info("syncTuiWorkItems: projectId={}, tuiId={}, triggerId={}, triggerSyncEnabled={}",
                projectId, tuiId, effectiveTriggerId, pingCodeProperties.isTriggerSyncEnabled());

        int pageIndex = 0;
        int pageSize = 100;
        while (true) {
            Object result = pingCodeFeignClient.listAllWorkItems(projectId, createdBetween, true, pageIndex, pageSize);
            Map<String, Object> resultMap = (Map<String, Object>) result;
            List<Map<String, Object>> values = (List<Map<String, Object>>) resultMap.get("values");
            if (CollectionUtils.isEmpty(values)) {
                break;
            }
            for (Map<String, Object> item : values) {
                String itemId = (String) item.get("id");
                if (itemId == null) continue;
                if (isDeletedWorkItem(item)) {
                    deletedIds.add(itemId);
                    continue;
                }
                Map<String, Object> properties = (Map<String, Object>) item.get("properties");
                String sourceValue = properties != null ? (String) properties.get(PingCodeUtils.SOURCE_PROPERTY_KEY) : null;
                boolean isTui = tuiId != null && tuiId.equals(sourceValue);
                boolean isTrigger = effectiveTriggerId != null && effectiveTriggerId.equals(sourceValue);
                if (isTui || isTrigger) {
                    fillProjectId(item, projectId);
                    tuiWorkItems.add(item);
                } else {
                    nonTuiIds.add(itemId);
                }
            }
            Integer total = (Integer) resultMap.get("total");
            if (total != null && (pageIndex + 1) * pageSize >= total) {
                break;
            }
            pageIndex++;
        }
    }

    /**
     * 判断工作项是否已被删除（include_deleted=true 时列表会一并返回已删除项，字段值为 1/true）。
     */
    private boolean isDeletedWorkItem(Map<String, Object> item) {
        Object value = item.get(IS_DELETED_KEY);
        if (value == null) {
            return false;
        }
        if (value instanceof Number number) {
            return number.intValue() == 1;
        }
        if (value instanceof Boolean bool) {
            return bool;
        }
        String text = String.valueOf(value);
        return "1".equals(text) || "true".equalsIgnoreCase(text);
    }

    private void fillProjectId(Map<String, Object> item, String projectId) {
        Object project = item.get("project");
        if (project instanceof Map<?, ?> projectMap) {
            ((Map<String, Object>) projectMap).putIfAbsent("id", projectId);
            return;
        }
        Map<String, Object> projectMap = new HashMap<>();
        projectMap.put("id", projectId);
        item.put("project", projectMap);
    }

    /**
     * 定时同步 chuangjianlaiyuan 属性中 tui/trigger/mpci 选项的 _id 缓存到 Redis（mpci 为可选项，存在才缓存）
     */
    public void syncChuangjianlaiyuanCache() {
        List<String> projectIds = pingCodeProperties.getProjectIds();
        if (projectIds.isEmpty()) {
            log.warn("syncChuangjianlaiyuanCache: adc.pingcode.project-ids 未配置，跳过");
            return;
        }
        for (String projectId : projectIds) {
            syncChuangjianlaiyuanCache(projectId);
        }
    }

    private void syncChuangjianlaiyuanCache(String projectId) {
        // 直接使用 bug 类型查询属性，寻找 chuangjianlaiyuan
        Object propsResult = pingCodeFeignClient.getWorkItemsProperties(projectId, WORK_ITEM_TYPE_BUG);
        if (!(propsResult instanceof Map)) {
            log.warn("syncChuangjianlaiyuanCache: projectId={} 返回格式异常", projectId);
            return;
        }
        Map<String, Object> propsMap = (Map<String, Object>) propsResult;
        List<Map<String, Object>> properties = (List<Map<String, Object>>) propsMap.get("values");
        boolean foundTui = false;
        boolean foundTrigger = false;
        boolean foundMpci = false;
        for (Map<String, Object> prop : properties) {
            String propId = (String) prop.get("id");
            if (PingCodeUtils.SOURCE_PROPERTY_KEY.equals(propId)) {
                List<Map<String, Object>> options = (List<Map<String, Object>>) prop.get("options");
                if (CollectionUtils.isEmpty(options)) {
                    continue;
                }
                for (Map<String, Object> option : options) {
                    String optionText = (String) option.get("text");
                    String optionId = (String) option.get("_id");
                    if (optionId == null || optionId.isEmpty()) {
                        continue;
                    }
                    if (PingCodeUtils.SOURCE_TUI_OPTION_TEXT.equals(optionText)) {
                        pingCodeCacheRepository.saveChuangjianlaiyuanTuiId(projectId, optionId);
                        log.info("syncChuangjianlaiyuanCache: projectId={} 已缓存 tui._id={}", projectId, optionId);
                        foundTui = true;
                    } else if (PingCodeUtils.SOURCE_TRIGGER_OPTION_TEXT.equals(optionText)) {
                        pingCodeCacheRepository.saveChuangjianlaiyuanTriggerId(projectId, optionId);
                        log.info("syncChuangjianlaiyuanCache: projectId={} 已缓存 trigger._id={}", projectId, optionId);
                        foundTrigger = true;
                    } else if (PingCodeUtils.SOURCE_MPCI_OPTION_TEXT.equals(optionText)) {
                        pingCodeCacheRepository.saveChuangjianlaiyuanMpciId(projectId, optionId);
                        log.info("syncChuangjianlaiyuanCache: projectId={} 已缓存 mpci._id={}", projectId, optionId);
                        foundMpci = true;
                    }
                    if (foundTui && foundTrigger && foundMpci) {
                        return;
                    }
                }
            }
        }
        if (!foundTui) {
            log.warn("syncChuangjianlaiyuanCache: projectId={} 未找到 tui 选项", projectId);
        }
        if (!foundTrigger) {
            log.warn("syncChuangjianlaiyuanCache: projectId={} 未找到 trigger 选项", projectId);
        }
        // mpci 为可选项，未找到时不缓存也不告警
    }

    /**
     * 同步 PingCode 项目属性选项缓存到 Redis（车辆 + bug级别）
     * 一次 API 调用同时处理多个 select 类型属性，减少重复请求
     */
    public void syncProjectPropertyCache() {
        List<String> projectIds = pingCodeProperties.getProjectIds();
        for (String projectId : projectIds) {
            syncProjectPropertyCache(projectId);
        }
    }

    private void syncProjectPropertyCache(String projectId) {
        PingCodeProperties.ProjectConfig config = pingCodeProperties.findProject(projectId);
        String vehiclePropertyKey = config != null ? config.getVehiclePropertyKey() : null;
        String bugLevelPropertyKey = config != null ? config.getBugLevelPropertyKey() : null;
        if (!StringUtils.hasText(vehiclePropertyKey) && !StringUtils.hasText(bugLevelPropertyKey)) {
            log.warn("syncProjectPropertyCache: projectId={} 车辆属性和bug级别属性 key 均未配置", projectId);
            return;
        }

        Object propsResult = pingCodeFeignClient.getWorkItemsProperties(projectId, WORK_ITEM_TYPE_BUG);
        if (!(propsResult instanceof Map)) {
            log.warn("syncProjectPropertyCache: projectId={} getWorkItemsProperties 返回格式异常", projectId);
            return;
        }
        Map<String, Object> propsMap = (Map<String, Object>) propsResult;
        List<Map<String, Object>> properties = (List<Map<String, Object>>) propsMap.get("values");
        for (Map<String, Object> prop : properties) {
            String propId = (String) prop.get("id");
            if (StringUtils.hasText(vehiclePropertyKey) && vehiclePropertyKey.equals(propId)) {
                cacheOptions(projectId, prop, vehiclePropertyKey, true);
            } else if (StringUtils.hasText(bugLevelPropertyKey) && bugLevelPropertyKey.equals(propId)) {
                cacheOptions(projectId, prop, bugLevelPropertyKey, false);
            }
        }
    }

    private void cacheOptions(String projectId, Map<String, Object> prop, String propKey, boolean isVehicle) {
        List<Map<String, Object>> options = (List<Map<String, Object>>) prop.get("options");
        if (CollectionUtils.isEmpty(options)) {
            return;
        }
        Map<String, String> optionMap = new HashMap<>();
        for (Map<String, Object> option : options) {
            String optionId = (String) option.get("_id");
            String optionText = (String) option.get("text");
            if (optionId != null && !optionId.isEmpty()
                    && optionText != null && !optionText.isEmpty()) {
                optionMap.put(optionId, optionText);
            }
        }
        if (optionMap.isEmpty()) {
            return;
        }
        if (isVehicle) {
            pingCodeCacheRepository.saveVehicleOptions(projectId, optionMap);
            log.info("syncProjectPropertyCache: projectId={} 已缓存 {} 个车辆选项 propKey={}", projectId, optionMap.size(), propKey);
        } else {
            pingCodeCacheRepository.saveBugLevelOptions(projectId, optionMap);
            log.info("syncProjectPropertyCache: projectId={} 已缓存 {} 个bug级别选项 propKey={}", projectId, optionMap.size(), propKey);
        }
    }

    private String resolveVehiclePropertyKey(String projectId) {
        PingCodeProperties.ProjectConfig config = pingCodeProperties.findProject(projectId);
        if (config == null || !StringUtils.hasText(config.getVehiclePropertyKey())) {
            log.warn("PingCode 车辆属性 key 未配置 projectId={}", projectId);
            return null;
        }
        return config.getVehiclePropertyKey();
    }
}
