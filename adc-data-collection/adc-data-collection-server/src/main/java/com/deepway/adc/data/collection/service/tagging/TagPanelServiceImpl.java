package com.deepway.adc.data.collection.service.tagging;

import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagPanelRespVO;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagPlanDO;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagPlanItemDO;
import com.deepway.adc.data.collection.repository.tagging.TagPlanItemRepository;
import com.deepway.adc.data.collection.repository.tagging.TagPlanRepository;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.validation.annotation.Validated;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 管理后台 - 打标面板 Service 实现。
 *
 * <p>跨计划合并去重（Union），相同 (tagCode, tagValue) 保留排序首条；
 * 目录分组按首次出现顺序（LinkedHashMap）。</p>
 */
@Service
@Validated
@Slf4j
public class TagPanelServiceImpl implements TagPanelService {

    @Resource
    private TagPlanRepository tagPlanRepository;
    @Resource
    private TagPlanItemRepository tagPlanItemRepository;

    @Override
    public TagPanelRespVO getPanel(String vehicleNo, LocalDate bizDate) {
        // 1. 查进行中计划：plan_status=2，bizDate 在 [date_from, date_to] 区间，vehicle_scope 包含 vehicleNo
        List<TagPlanDO> plans = tagPlanRepository.selectListByVehicleAndDate(vehicleNo, bizDate);
        List<Long> planIds = plans.stream().map(TagPlanDO::getId).toList();

        TagPanelRespVO resp = new TagPanelRespVO();
        resp.setPlanIds(planIds);

        // 2. 无命中计划：返回空面板，HTTP 200
        if (planIds.isEmpty()) {
            resp.setGroups(List.of());
            log.info("[getPanel] 无命中计划，vehicleNo={}, bizDate={}", vehicleNo, bizDate);
            return resp;
        }

        // 3. 批量查明细，已按 sort_order ASC、plan_id ASC、id ASC 排序
        List<TagPlanItemDO> items = tagPlanItemRepository.selectListByPlanIds(planIds);

        // 4. 跨计划合并去重（Union），按 (tagCode, tagValue) 保留首条
        Map<String, TagPlanItemDO> dedup = new LinkedHashMap<>();
        for (TagPlanItemDO item : items) {
            String key = item.getTagCode() + "|" + item.getTagValue();
            dedup.putIfAbsent(key, item);
        }

        // 5. 按目录分组，保持首次出现顺序
        Map<String, TagPanelRespVO.PanelGroup> groupMap = new LinkedHashMap<>();
        for (TagPlanItemDO item : dedup.values()) {
            String categoryCode = item.getCategoryCode() == null ? "" : item.getCategoryCode();
            TagPanelRespVO.PanelGroup group = groupMap.computeIfAbsent(categoryCode, key -> {
                TagPanelRespVO.PanelGroup g = new TagPanelRespVO.PanelGroup();
                g.setCategoryCode(key);
                g.setCategoryPath(item.getCategoryPath() == null ? List.of() : item.getCategoryPath());
                g.setButtons(new ArrayList<>());
                return g;
            });
            TagPanelRespVO.PanelButton button = new TagPanelRespVO.PanelButton();
            button.setPlanItemId(item.getId());
            button.setPlanId(item.getPlanId());
            button.setTagCode(item.getTagCode());
            button.setTagName(item.getTagName());
            button.setValueType(item.getValueType());
            button.setTagValue(item.getTagValue());
            button.setSortOrder(item.getSortOrder());
            group.getButtons().add(button);
        }

        resp.setGroups(new ArrayList<>(groupMap.values()));
        log.info("[getPanel] 拉取面板，vehicleNo={}, bizDate={}, planIds={}, itemCount={}, dedupCount={}, groupCount={}",
                vehicleNo, bizDate, planIds, items.size(), dedup.size(), groupMap.size());
        return resp;
    }
}
