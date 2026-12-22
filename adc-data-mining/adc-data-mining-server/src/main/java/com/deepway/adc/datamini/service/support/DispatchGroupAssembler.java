package com.deepway.adc.datamini.service.support;

import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagGapDO;
import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 发起分组装配器（设计文档 §5.2 发起分组算法，纯函数便于单测）
 * <p>
 * 规则：按 pipeline_id 分组，同组内按 tagger 归并；一组 = 平台一次 run，
 * 携带组内各 tagger 声明版本 + 去重后的 clip 清单。
 * 例：4 个 tagger 绑定同一 pipeline → 1 组 → 1 次 run。
 * 平台报文视角：{@link #buildTaskItems} 把组反转为逐 clip 任务项
 * （vin / clip_no / taggers[{taggerKey, version}]）。
 */
public final class DispatchGroupAssembler {

    private DispatchGroupAssembler() {
    }

    /**
     * @param gaps                  校验后的待发起缺口（task_id 已归集）
     * @param pipelineIdByTagger    taggerId → 宿主流水线（tagger.pipeline_id）
     * @param activeVersionByTagger taggerId → 发起时点 ACTIVE 版本
     */
    public static List<PipelineGroup> assemble(List<TaggerClipTagGapDO> gaps,
                                               Map<Long, String> pipelineIdByTagger,
                                               Map<Long, String> activeVersionByTagger) {
        // pipeline_id → 组；LinkedHashMap 保持稳定顺序（便于幂等重试与测试断言）
        Map<String, PipelineGroup> groups = new LinkedHashMap<>();
        for (TaggerClipTagGapDO gap : gaps) {
            String pipelineId = pipelineIdByTagger.get(gap.getTaggerId());
            String version = activeVersionByTagger.get(gap.getTaggerId());
            if (pipelineId == null || version == null) {
                // 调用方（DispatchService）已完成配置校验，此处防御性跳过
                continue;
            }
            PipelineGroup group = groups.computeIfAbsent(pipelineId,
                    pid -> new PipelineGroup(pid, new ArrayList<>()));
            GroupItem item = findOrCreateByTagger(group, gap.getTaggerId());
            item.setVersion(version);
            item.getClipNos().add(gap.getClipNo());
        }
        return new ArrayList<>(groups.values());
    }

    private static GroupItem findOrCreateByTagger(PipelineGroup group, Long taggerId) {
        return group.getItems().stream()
                .filter(i -> i.getTaggerId().equals(taggerId))
                .findFirst()
                .orElseGet(() -> {
                    GroupItem item = new GroupItem(taggerId, null, new LinkedHashSet<>());
                    group.getItems().add(item);
                    return item;
                });
    }

    /**
     * 组 → 平台报文任务项（发起契约固定：parameters.tasks 逐 clip 一项，
     * taggers 为该 clip 涉及的全部 tagger，taggerKey 即 tagger.tagger_code）
     *
     * @param taggerKeyByTagger taggerId → 平台 taggerKey（tagger.tagger_code）
     * @param vinByClipNo       clipNo → 车辆标识（dm_clip.vehicle_id）
     * @return 任务项清单（组内顺序稳定，重试可复现）；clip 缺 vin（新 clip 场景
     *         ClipCreated 消息先于 dm_clip 落库到达）时 vin 为 null 照常发起；
     *         任一 tagger 缺 taggerKey 返回 null（调用方整组失败，缺口保留待重试）
     */
    public static List<TaskItem> buildTaskItems(PipelineGroup group,
                                                Map<Long, String> taggerKeyByTagger,
                                                Map<String, String> vinByClipNo) {
        // 组结构（tagger → clips）反转为报文结构（clip → taggers），LinkedHashMap 保持稳定顺序
        Map<String, List<TaggerRef>> taggersByClip = new LinkedHashMap<>();
        for (GroupItem item : group.getItems()) {
            String taggerKey = taggerKeyByTagger.get(item.getTaggerId());
            if (taggerKey == null) {
                return null;
            }
            for (String clipNo : item.getClipNos()) {
                taggersByClip.computeIfAbsent(clipNo, k -> new ArrayList<>())
                        .add(new TaggerRef(taggerKey, item.getVersion()));
            }
        }
        // vin 允许缺失（新 clip 未落库时查不到），vin 为 null 照常发起；仅 taggerKey 缺失视为异常整组失败
        List<TaskItem> tasks = new ArrayList<>(taggersByClip.size());
        for (Map.Entry<String, List<TaggerRef>> entry : taggersByClip.entrySet()) {
            tasks.add(new TaskItem(vinByClipNo.get(entry.getKey()), entry.getKey(), entry.getValue()));
        }
        return tasks;
    }

    /**
     * 平台一次 run 的发起组（同 pipeline 的全部任务项）
     */
    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class PipelineGroup {

        /** 流水线 ID */
        private String pipelineId;

        /** 组内 tagger 发起明细（每 tagger 一项） */
        private List<GroupItem> items;

        /** 该 run 涉及的全部 clip（去重，LinkedHashSet 保持稳定顺序） */
        public Set<String> mergedClipNos() {
            Set<String> clipNos = new LinkedHashSet<>();
            for (GroupItem item : items) {
                clipNos.addAll(item.getClipNos());
            }
            return clipNos;
        }
    }

    /**
     * 组内单个 tagger 的发起明细
     */
    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class GroupItem {

        private Long taggerId;

        /** 声明版本（发起时点 ACTIVE 版本，§6 防线①②） */
        private String version;

        /** 该 tagger 本批的 clip 清单 */
        private Set<String> clipNos;
    }

    /**
     * 平台报文任务项（parameters.tasks[]，契约固定：vin + clip_no + taggers）
     */
    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class TaskItem {

        /** 车辆标识（dm_clip.vehicle_id）；新 clip 未落库时可为 null，允许缺 vin 发起 */
        private String vin;

        /** 上游业务编号（dm_clip.clip_no） */
        @JsonProperty("clip_no")
        private String clipNo;

        /** 本 clip 待执行的 tagger 清单 */
        private List<TaggerRef> taggers;
    }

    /**
     * 报文任务项内单个 tagger（tasks[].taggers[]，契约固定：taggerKey + version）
     */
    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class TaggerRef {

        /** tagger 业务唯一码（tagger.tagger_code） */
        private String taggerKey;

        /** 声明版本（发起时点 ACTIVE 版本，§6 防线①②） */
        private String version;
    }
}
