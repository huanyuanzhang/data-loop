package com.deepway.adc.datamini.service.adapter.metadata;

import com.deepway.adc.datamini.controller.vo.clip.DatasetRefReqVO;
import com.deepway.adc.datamini.controller.vo.clip.MetadataFilterReqVO;
import com.deepway.adc.datamini.controller.vo.clip.TimeRangeReqVO;
import com.deepway.adc.datamini.enums.ClipSourceTypeEnum;
import java.util.*;

/**
 * Metadata 条件 → SelectDB SQL 构建器
 */
public class MetadataQueryBuilder {

    /**
     * taskTypeList / taskType 特殊值：未送标，对应 label_status 为空对象（"{}"）
     */
    public static final String TASK_TYPE_NO_LABEL = "no_label";

    /** 完整 clip_id 长度：clipNo trim 后长度=60 视为完整编号，按精确等值下推，否则 LIKE '%…%'（对齐 tag 查询下推语义） */
    public static final int CLIP_NO_EXACT_LENGTH = 60;

    /**
     * 将 MetadataFilterReqVO 转换为查询条件 Map（用于 MyBatis 参数）
     *
     * @param filter      元数据过滤条件
     * @param collectTime 采集时间范围（已从 MetadataFilterReqVO 独立到入参层级）
     * @param dataset     数据集引用（仅 datasetStatus=true 时生效，取 datasetId / versionId 作为过滤条件；
     *                    仅版本增量时附带 versionReleaseTime，子查询内限定 create_time）
     */
    public Map<String, Object> buildConditions(MetadataFilterReqVO filter, TimeRangeReqVO collectTime, DatasetRefReqVO dataset) {
        if (filter == null && collectTime == null) {
            return Map.of();
        }
        Map<String, Object> conditions = new LinkedHashMap<>();

        if (collectTime != null) {
            conditions.put("collectTimeStart", collectTime.getStart());
            conditions.put("collectTimeEnd", collectTime.getEnd());
        }
        if (filter != null) {
            if (filter.getClipNo() != null && !filter.getClipNo().isBlank()) {
                // clipNo 过滤：trim 后长度=60（完整 clip_id）→ 精确等值下推，否则 LIKE '%…%'（对齐 tag 查询下推语义）
                String clipNo = filter.getClipNo().trim();
                conditions.put("clipNoFilter", clipNo);
                conditions.put("clipNoExact", clipNo.length() == CLIP_NO_EXACT_LENGTH);
            }
            // clipNos 批量过滤：trim/去空/去重（appendNonBlank），与单值 clipNo 同时传入时 AND 交集
            List<String> clipNos = new ArrayList<>();
            appendNonBlank(clipNos, filter.getClipNos());
            if (!clipNos.isEmpty()) {
                conditions.put("clipNos", clipNos);
            }
            if (filter.getVehicleIds() != null && !filter.getVehicleIds().isEmpty()) {
                conditions.put("vehicleIds", filter.getVehicleIds());
            }
            // sourceTypes：pingcodes 非空时插入 PINGCODE 值（PINGCODE 来源的 source_ref_id 即 pincode）
            List<String> sourceTypeNames = new ArrayList<>();
            if (filter.getSourceTypes() != null && !filter.getSourceTypes().isEmpty()) {
                filter.getSourceTypes().stream().map(Enum::name).forEach(sourceTypeNames::add);
            }
            if (filter.getPingcodes() != null && !filter.getPingcodes().isEmpty()
                    && !sourceTypeNames.contains(ClipSourceTypeEnum.PINGCODE.name())) {
                sourceTypeNames.add(ClipSourceTypeEnum.PINGCODE.name());
            }
            if (!sourceTypeNames.isEmpty()) {
                conditions.put("sourceTypes", sourceTypeNames);
            }
            if (filter.getQualityStatus() != null) {
                conditions.put("qualityStatus", filter.getQualityStatus().name());
            }
            if (filter.getStandardizationStatus() != null) {
                conditions.put("standardizationStatus", filter.getStandardizationStatus().name());
            }
            if (filter.getArtifactTypes() != null && !filter.getArtifactTypes().isEmpty()) {
                conditions.put("artifactTypes", filter.getArtifactTypes().stream()
                        .map(Enum::name).toList());
            }
            if (filter.getLifecycleStatus() != null) {
                conditions.put("lifecycleStatus", filter.getLifecycleStatus().name());
            }
            if (filter.getLabelingStatus() != null) {
                conditions.put("labelingStatus", filter.getLabelingStatus());
            }
            putLabelStatusConditions(conditions, filter.getTaskTypeList(), filter.getTaskType());
            if (filter.getDatasetStatus() != null) {
                conditions.put("datasetStatus", filter.getDatasetStatus());
            }
            if (dataset != null) {
                if (dataset.getDatasetId() != null) {
                    conditions.put("datasetId", dataset.getDatasetId());
                }
                if (dataset.getVersionId() != null) {
                    conditions.put("versionId", dataset.getVersionId());
                }
                // 预热状态过滤：仅在 datasetId 非空（dataset 子查询生效）时携带，子查询内与 dataset_id 同级 AND
                if (dataset.getDatasetId() != null) {
                    if (dataset.getClipPreheatStatusList() != null && !dataset.getClipPreheatStatusList().isEmpty()) {
                        conditions.put("clipPreheatStatusList", dataset.getClipPreheatStatusList());
                    }
                    if (dataset.getGtPreheatStatusList() != null && !dataset.getGtPreheatStatusList().isEmpty()) {
                        conditions.put("gtPreheatStatusList", dataset.getGtPreheatStatusList());
                    }
                    // 仅版本增量：子查询内追加 create_time > 版本发布时间
                    if (Boolean.TRUE.equals(dataset.getOnlyVersionIncrement())
                            && dataset.getVersionReleaseTime() != null && !dataset.getVersionReleaseTime().isBlank()) {
                        conditions.put("versionReleaseTime", dataset.getVersionReleaseTime().trim());
                    }
                }
            }
            // sourceRefIds：与 pingcodes 合并去重（两者同时传值时取并集），共用一个条件键按 IN 列表渲染
            List<String> sourceRefIds = new ArrayList<>();
            if (filter.getSourceRefIds() != null && !filter.getSourceRefIds().isEmpty()) {
                filter.getSourceRefIds().stream()
                        .filter(id -> !sourceRefIds.contains(id))
                        .forEach(sourceRefIds::add);
            }
            if (filter.getPingcodes() != null && !filter.getPingcodes().isEmpty()) {
                filter.getPingcodes().stream()
                        .filter(pc -> !sourceRefIds.contains(pc))
                        .forEach(sourceRefIds::add);
            }
            if (!sourceRefIds.isEmpty()) {
                conditions.put("sourceRefIds", sourceRefIds);
            }
            if (filter.getCutSourceType() != null && !filter.getCutSourceType().isBlank()) {
                conditions.put("cutSourceType", filter.getCutSourceType());
            }
            if (filter.getCutSourceIds() != null && !filter.getCutSourceIds().isEmpty()) {
                conditions.put("cutSourceIds", filter.getCutSourceIds());
            }
        }
        return conditions;
    }

    /**
     * taskTypeList / taskType → label_status（JSON 对象，key 为标注项目名）查询条件。
     * <ul>
     *   <li>taskTypeList 含有效值时优先（多选，取值之间 OR 关系）；否则回退单值 taskType（兼容旧版本）</li>
     *   <li>null / 空白：不下任何条件，即不查询 label_status 字段</li>
     *   <li>no_label：未送标，label_status 为空对象（"{}"）</li>
     *   <li>其他值（标注项目名，如 traffic_light）：已送标，仅判断 label_status 是否存在该 key（不校验取值）</li>
     * </ul>
     * no_label 与项目名混合时（如 ["no_label", "3d_fusion"]）整体为 OR：空对象 或 含任一 key。
     * 键名以绑定参数下传（不拼接进 SQL）：键不存在时存在性判断返回 FALSE，条件自然不命中。
     * {@code labelStatus*} 为列名 label_status 的驼峰前缀（非 status 值）：labelStatusProjects=项目名列表（PG 用），
     * labelStatusPaths=由同批项目名派生的 $.键名 列表（SelectDB/Doris 用）。PG 走 {@code jsonb_exists}，
     * SelectDB 走 {@code json_exists_path}（PG 的 ? 操作符与 JDBC 占位符冲突，用函数形式）。
     */
    private void putLabelStatusConditions(Map<String, Object> conditions, List<String> taskTypeList, String taskType) {
        List<String> taskTypes = new ArrayList<>();
        appendNonBlank(taskTypes, taskTypeList);
        if (taskTypes.isEmpty()) {
            appendNonBlank(taskTypes, taskType == null ? null : List.of(taskType));
        }
        if (taskTypes.isEmpty()) {
            return;
        }
        boolean noLabel = false;
        List<String> projects = new ArrayList<>();
        List<String> paths = new ArrayList<>();
        for (String value : taskTypes) {
            if (TASK_TYPE_NO_LABEL.equalsIgnoreCase(value)) {
                noLabel = true;
                continue;
            }
            if (!projects.contains(value)) {
                projects.add(value);
                paths.add("$." + value);
            }
        }
        if (noLabel) {
            conditions.put("labelStatusNoLabel", Boolean.TRUE);
        }
        if (!projects.isEmpty()) {
            // 项目名 → 存在性条件：labelStatusProjects 供 PG jsonb_exists；labelStatusPaths（$.键名）供 SelectDB json_exists_path
            conditions.put("labelStatusProjects", projects);
            conditions.put("labelStatusPaths", paths);
        }
    }

    /**
     * 追加去除首尾空白后的非空值（过滤 null/空白与重复项，保留首次出现顺序）。
     */
    private static void appendNonBlank(List<String> target, List<String> values) {
        if (values == null) {
            return;
        }
        for (String value : values) {
            String trimmed = value == null ? null : value.trim();
            if (trimmed == null || trimmed.isEmpty() || target.contains(trimmed)) {
                continue;
            }
            target.add(trimmed);
        }
    }

    /**
     * 构建排序子句
     */
    public String buildOrderBy(String sortField, String direction) {
        if (sortField == null || sortField.isBlank()) {
            return "ORDER BY collect_time DESC";
        }
        String column = switch (sortField) {
            case "collectTime" -> "collect_time";
            case "qualityScore" -> "quality_score";
            case "durationSec" -> "duration_sec";
            default -> sortField;
        };
        String dir = "DESC".equalsIgnoreCase(direction) ? "DESC" : "ASC";
        return "ORDER BY " + column + " " + dir;
    }
}
