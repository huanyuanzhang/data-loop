package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagGapDO;
import com.deepway.adc.datamini.service.support.DispatchGroupAssembler;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 发起分组装配器单元测试（§5.2：按 pipeline 分组，同 pipeline 多 tagger 合并为一次 run）
 */
class DispatchGroupAssemblerTest {

    private static TaggerClipTagGapDO gap(String clipNo, Long taggerId) {
        TaggerClipTagGapDO gap = new TaggerClipTagGapDO();
        gap.setClipNo(clipNo);
        gap.setTaggerId(taggerId);
        return gap;
    }

    @Test
    void fourTaggersOnePipelineAssemblesOneRun() {
        // §5.2 示例：4 个 tagger 绑定同一 pipeline → 1 组 → 1 次 run
        List<TaggerClipTagGapDO> gaps = List.of(
                gap("c1", 1L), gap("c2", 2L), gap("c3", 3L), gap("c4", 4L));
        Map<Long, String> pipelineIds = Map.of(1L, "10", 2L, "10", 3L, "10", 4L, "10");
        Map<Long, String> versions = Map.of(1L, "v1.0", 2L, "v1.2", 3L, "v1.0", 4L, "v2.0");

        List<DispatchGroupAssembler.PipelineGroup> groups =
                DispatchGroupAssembler.assemble(gaps, pipelineIds, versions);

        assertEquals(1, groups.size());
        DispatchGroupAssembler.PipelineGroup group = groups.get(0);
        assertEquals("10", group.getPipelineId());
        assertEquals(4, group.getItems().size());
        assertEquals(4, group.mergedClipNos().size());
    }

    @Test
    void samePipelineSameTaggerMergesClipIds() {
        List<TaggerClipTagGapDO> gaps = List.of(gap("c1", 1L), gap("c2", 1L), gap("c1", 2L));
        Map<Long, String> pipelineIds = Map.of(1L, "10", 2L, "10");
        Map<Long, String> versions = Map.of(1L, "v1.0", 2L, "v1.0");

        List<DispatchGroupAssembler.PipelineGroup> groups =
                DispatchGroupAssembler.assemble(gaps, pipelineIds, versions);

        assertEquals(1, groups.size());
        DispatchGroupAssembler.GroupItem tagger1 = groups.get(0).getItems().stream()
                .filter(i -> i.getTaggerId().equals(1L)).findFirst().orElseThrow();
        // 同 tagger 的两个 clip 归并到同一任务项
        assertEquals(2, tagger1.getClipNos().size());
        // 跨 tagger 去重合并（c1 由两个 tagger 共享）
        assertEquals(2, groups.get(0).mergedClipNos().size());
    }

    @Test
    void differentPipelinesProduceDistinctGroups() {
        List<TaggerClipTagGapDO> gaps = List.of(gap("c1", 1L), gap("c2", 2L));
        Map<Long, String> pipelineIds = Map.of(1L, "10", 2L, "20");
        Map<Long, String> versions = Map.of(1L, "v1.0", 2L, "v1.0");

        List<DispatchGroupAssembler.PipelineGroup> groups =
                DispatchGroupAssembler.assemble(gaps, pipelineIds, versions);

        assertEquals(2, groups.size());
    }

    @Test
    void missingPipelineOrVersionSkipsDefensively() {
        List<TaggerClipTagGapDO> gaps = List.of(gap("c1", 1L), gap("c2", 2L), gap("c3", 3L));
        Map<Long, String> pipelineIds = Map.of(1L, "10");
        Map<Long, String> versions = Map.of(1L, "v1.0", 2L, "v1.0");

        List<DispatchGroupAssembler.PipelineGroup> groups =
                DispatchGroupAssembler.assemble(gaps, pipelineIds, versions);

        // tagger2 未绑定流水线、tagger3 无版本：防御性跳过
        assertEquals(1, groups.size());
        assertEquals(1, groups.get(0).getItems().size());
        assertTrue(groups.get(0).mergedClipNos().contains("c1"));
    }

    @Test
    void buildTaskItemsMergesTaggersPerClip() {
        // 报文契约：逐 clip 一项，同一 clip 多 tagger 时 taggers 数组合并
        DispatchGroupAssembler.PipelineGroup group =
                new DispatchGroupAssembler.PipelineGroup("10", new ArrayList<>());
        group.getItems().add(new DispatchGroupAssembler.GroupItem(1L, "v1.0",
                new LinkedHashSet<>(List.of("c1", "c2"))));
        group.getItems().add(new DispatchGroupAssembler.GroupItem(2L, "v1.1",
                new LinkedHashSet<>(List.of("c1"))));
        Map<Long, String> taggerKeys = Map.of(1L, "EgoFrameTagger", 2L, "ObsFrameTagger");
        Map<String, String> vins = Map.of("c1", "vin_1", "c2", "vin_1");

        List<DispatchGroupAssembler.TaskItem> tasks =
                DispatchGroupAssembler.buildTaskItems(group, taggerKeys, vins);

        assertEquals(2, tasks.size());
        DispatchGroupAssembler.TaskItem c1 = tasks.stream()
                .filter(t -> t.getClipNo().equals("c1")).findFirst().orElseThrow();
        assertEquals("vin_1", c1.getVin());
        assertEquals(2, c1.getTaggers().size());
        assertTrue(c1.getTaggers().stream()
                .anyMatch(t -> t.getTaggerKey().equals("EgoFrameTagger") && t.getVersion().equals("v1.0")));
        assertTrue(c1.getTaggers().stream()
                .anyMatch(t -> t.getTaggerKey().equals("ObsFrameTagger") && t.getVersion().equals("v1.1")));
        DispatchGroupAssembler.TaskItem c2 = tasks.stream()
                .filter(t -> t.getClipNo().equals("c2")).findFirst().orElseThrow();
        assertEquals(1, c2.getTaggers().size());
    }

    @Test
    void buildTaskItemsAllowsMissingVin() {
        DispatchGroupAssembler.PipelineGroup group =
                new DispatchGroupAssembler.PipelineGroup("10", new ArrayList<>());
        group.getItems().add(new DispatchGroupAssembler.GroupItem(1L, "v1.0",
                new LinkedHashSet<>(List.of("c1"))));

        // c1 缺 vin（新 clip 未落库）：不阻塞发起，vin 为 null 照常组装
        List<DispatchGroupAssembler.TaskItem> tasks =
                DispatchGroupAssembler.buildTaskItems(group, Map.of(1L, "EgoFrameTagger"), Map.of());

        assertEquals(1, tasks.size());
        assertNull(tasks.get(0).getVin());
        assertEquals("c1", tasks.get(0).getClipNo());
        assertEquals(1, tasks.get(0).getTaggers().size());
    }

    @Test
    void buildTaskItemsFailsOnMissingTaggerKey() {
        DispatchGroupAssembler.PipelineGroup group =
                new DispatchGroupAssembler.PipelineGroup("10", new ArrayList<>());
        group.getItems().add(new DispatchGroupAssembler.GroupItem(1L, "v1.0",
                new LinkedHashSet<>(List.of("c1"))));

        // tagger1 缺 taggerKey：整组失败返回 null
        assertNull(DispatchGroupAssembler.buildTaskItems(group, Map.of(), Map.of("c1", "vin_1")));
    }
}
