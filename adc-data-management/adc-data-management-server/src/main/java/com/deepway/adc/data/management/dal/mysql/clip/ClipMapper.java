package com.deepway.adc.data.management.dal.mysql.clip;

import cn.hutool.core.collection.CollUtil;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipPageReqVO;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipSearchExportReqVO;
import com.deepway.adc.data.management.dal.dataobject.clip.ClipDO;
import com.deepway.adc.data.management.enums.clip.ClipSourceTypeEnum;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.mybatis.core.mapper.BaseMapperX;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Clip Mapper
 */
@Mapper
public interface ClipMapper extends BaseMapperX<ClipDO> {

    // 允许排序的字段白名单（驼峰命名），防止 SQL 注入
    Set<String> ALLOWED_SORT_FIELDS = new HashSet<>(Arrays.asList(
            "id", "clipNo", "vehicleId", "sourceType", "processStatus",
            "qualityStatus", "lifecycleStatus", "startTime", "endTime",
            "durationSec", "createTime", "updateTime"
    ));

    /** 标注任务类型过滤：未送标（label_status 为空）的固定取值 */
    String LABEL_TASK_TYPE_NONE = "no_label";

    default PageResult<ClipDO> selectPage(ClipPageReqVO reqVO) {
        QueryWrapper<ClipDO> queryWrapper = new QueryWrapper<>();
        // 按数据集版本过滤：clip.id 需为该版本下的 CLIP 条目（versionId 为 Long，无注入风险）
        if (reqVO.getVersionId() != null) {
            queryWrapper.inSql("id",
                    "SELECT item_ref_id FROM dm_dataset_item WHERE version_id = " + reqVO.getVersionId()
                            + " AND item_type = 'CLIP' AND deleted = 0");
        }
        queryWrapper.like(StringUtils.hasText(reqVO.getClipNo()), "clip_no", reqVO.getClipNo())
                .like(StringUtils.hasText(reqVO.getVehicleId()), "vehicle_id", reqVO.getVehicleId())
                .eq(StringUtils.hasText(reqVO.getSourceType()), "source_type", reqVO.getSourceType())
                .in(CollUtil.isNotEmpty(reqVO.getSourceRefIds()), "source_ref_id", reqVO.getSourceRefIds())
                .eq(StringUtils.hasText(reqVO.getCutSourceType()), "cut_source_type", reqVO.getCutSourceType())
                .in(CollUtil.isNotEmpty(reqVO.getCutSourceIds()), "cut_source_id", reqVO.getCutSourceIds())
                .eq(StringUtils.hasText(reqVO.getProcessStatus()), "process_status", reqVO.getProcessStatus())
                .eq(StringUtils.hasText(reqVO.getQualityStatus()), "quality_status", reqVO.getQualityStatus())
                .eq(StringUtils.hasText(reqVO.getLifecycleStatus()), "lifecycle_status", reqVO.getLifecycleStatus())
                .ge(reqVO.getStartTimeBegin() != null, "start_time", reqVO.getStartTimeBegin())
                .le(reqVO.getStartTimeEnd() != null, "start_time", reqVO.getStartTimeEnd())
                .eq(reqVO.getDurationSec() != null, "duration_sec", reqVO.getDurationSec());

        // 标注项目过滤（OR 关系）：taskTypeList 多选优先，taskType 单选兼容旧版本；
        // no_label = 未送标（label_status 为空对象），其他值 = 该任务类型已送标（label_status 含该 key）
        List<String> taskTypes = CollUtil.isNotEmpty(reqVO.getTaskTypeList())
                ? reqVO.getTaskTypeList()
                : (StringUtils.hasText(reqVO.getTaskType())
                        ? Collections.singletonList(reqVO.getTaskType())
                        : Collections.emptyList());
        if (CollUtil.isNotEmpty(taskTypes)) {
            boolean includeNone = taskTypes.stream()
                    .anyMatch(LABEL_TASK_TYPE_NONE::equalsIgnoreCase);
            List<String> concreteTypes = taskTypes.stream()
                    .filter(taskType -> !LABEL_TASK_TYPE_NONE.equalsIgnoreCase(taskType))
                    .toList();
            // and(w -> ...) 生成括号分组；apply 之间用 or() 连接，每个 apply 占位符独立编号
            queryWrapper.and(w -> {
                if (includeNone) {
                    w.apply("label_status = '{}'::jsonb");
                }
                for (int i = 0; i < concreteTypes.size(); i++) {
                    if (includeNone || i > 0) {
                        w.or();
                    }
                    // jsonb_exists 等价于 ? 操作符，规避 JDBC 占位符冲突
                    w.apply("jsonb_exists(label_status, {0})", concreteTypes.get(i));
                }
            });
        }

        // 动态排序（白名单 + 驼峰转下划线）
        String sortField = reqVO.getSortField();
        String sortOrder = reqVO.getSortOrder();
        if (StringUtils.hasText(sortField) && ALLOWED_SORT_FIELDS.contains(sortField)) {
            String column = camelToUnderscore(sortField);
            if ("asc".equalsIgnoreCase(sortOrder)) {
                queryWrapper.orderByAsc(column);
            } else {
                queryWrapper.orderByDesc(column);
            }
        } else {
            queryWrapper.orderByDesc("id");
        }
        return selectPage(reqVO, queryWrapper);
    }

    /**
     * 数据挖掘页面查询条件导出：仅覆盖非标签查询条件（标签检索由挖掘服务查询引擎实现），不分页按 id 升序全量返回
     */
    default List<ClipDO> selectSearchExportList(ClipSearchExportReqVO reqVO) {
        return selectList(buildSearchExportQuery(reqVO).orderByAsc("id"));
    }

    /**
     * 导出清单总数（与 selectSearchExportList 同条件，供游标导出首批计算总量）。
     * 与行组装的剔除规则同口径：仅计入存在 ebag 形态 raw_segment 产物（非 db3）的 Clip，
     * 缺失产物或仅 db3 形态的 Clip 不计入；仅首批调用一次
     */
    default Long selectCountSearchExport(ClipSearchExportReqVO reqVO) {
        return selectCount(buildSearchExportQuery(reqVO)
                .apply("EXISTS (SELECT 1 FROM dm_artifact a WHERE a.clip_id = dm_clip.id AND a.deleted = 0"
                        + " AND a.status = 'AVAILABLE' AND a.artifact_type = 'clip.raw_segment'"
                        + " AND NOT (LOWER(a.storage_format) = 'db3' OR LOWER(a.storage_uri) LIKE '%.db3'))"));
    }

    /** 游标分批查询导出清单：id > lastClipId 升序取 limit 条（id 为自增主键，游标推进稳定；limit 已在服务层白名单化） */
    default List<ClipDO> selectSearchExportPage(ClipSearchExportReqVO reqVO, long lastClipId, int limit) {
        return selectList(buildSearchExportQuery(reqVO)
                .gt("id", lastClipId)
                .orderByAsc("id")
                .last("LIMIT " + limit));
    }

    /** 组装导出查询条件（不含排序/分页，供全量/计数/游标分批复用） */
    private QueryWrapper<ClipDO> buildSearchExportQuery(ClipSearchExportReqVO reqVO) {
        QueryWrapper<ClipDO> queryWrapper = new QueryWrapper<>();

        // 数据集范围：versionId 优先，只传 datasetId 时按数据集最新版本过滤；
        // 增量（仅本版新增：条目 create_time 晚于上一已发布版本发布时间）与 clip/GT 预热状态同为条目级过滤，
        // 统一走关联 dm_dataset_item 的 EXISTS 子查询；所有外部值走 {n} 占位符，防注入
        ClipSearchExportReqVO.DatasetScope dataset = reqVO.getDataset();
        if (dataset != null && (dataset.getVersionId() != null || dataset.getDatasetId() != null
                || Boolean.TRUE.equals(dataset.getOnlyVersionIncrement())
                || CollUtil.isNotEmpty(dataset.getClipPreheatStatusList())
                || CollUtil.isNotEmpty(dataset.getGtPreheatStatusList()))) {
            List<Object> itemArgs = new ArrayList<>();
            StringBuilder itemSub = new StringBuilder(
                    "EXISTS (SELECT 1 FROM dm_dataset_item i WHERE i.item_type = 'CLIP' AND i.deleted = 0"
                            + " AND i.item_ref_id = dm_clip.id");
            if (dataset.getVersionId() != null) {
                itemSub.append(" AND i.version_id = ").append(nextPlaceholder(itemArgs, dataset.getVersionId()));
            } else if (dataset.getDatasetId() != null) {
                itemSub.append(" AND i.version_id = (SELECT latest_version_id FROM dm_dataset WHERE id = ")
                        .append(nextPlaceholder(itemArgs, dataset.getDatasetId())).append(" AND deleted = 0)");
            }
            if (Boolean.TRUE.equals(dataset.getOnlyVersionIncrement())
                    && StringUtils.hasText(dataset.getVersionReleaseTime())) {
                itemSub.append(" AND i.create_time > ")
                        .append(nextPlaceholder(itemArgs, dataset.getVersionReleaseTime())).append("::timestamp");
            }
            if (CollUtil.isNotEmpty(dataset.getClipPreheatStatusList())) {
                itemSub.append(" AND i.preheat_status IN (")
                        .append(joinPlaceholders(dataset.getClipPreheatStatusList(), itemArgs)).append(")");
            }
            // GT 预热：每个 (labelType, statuses) 校验条目 gt_preheat_status 中该标注项目的状态，多个项目之间 AND
            if (CollUtil.isNotEmpty(dataset.getGtPreheatStatusList())) {
                for (ClipSearchExportReqVO.GtPreheatFilter gtFilter : dataset.getGtPreheatStatusList()) {
                    if (gtFilter == null || !StringUtils.hasText(gtFilter.getLabelType())
                            || CollUtil.isEmpty(gtFilter.getStatuses())) {
                        continue;
                    }
                    itemSub.append(" AND i.gt_preheat_status -> ")
                            .append(nextPlaceholder(itemArgs, gtFilter.getLabelType()))
                            .append("::text ->> 'status' IN (")
                            .append(joinPlaceholders(gtFilter.getStatuses(), itemArgs)).append(")");
                }
            }
            itemSub.append(")");
            queryWrapper.apply(itemSub.toString(), itemArgs.toArray());
        }

        ClipSearchExportReqVO.MetadataFilter f = reqVO.getMetadataFilter();
        if (f != null) {
            // 勾选导出：按 clip_no 精确匹配，与其余条件 AND 组合
            queryWrapper.in(CollUtil.isNotEmpty(f.getClipNos()), "clip_no", f.getClipNos())
                    .like(StringUtils.hasText(f.getClipNo()), "clip_no", f.getClipNo())
                    .in(CollUtil.isNotEmpty(f.getVehicleIds()), "vehicle_id", f.getVehicleIds())
                    .in(CollUtil.isNotEmpty(f.getSourceTypes()), "source_type", f.getSourceTypes())
                    .in(CollUtil.isNotEmpty(f.getSourceRefIds()), "source_ref_id", f.getSourceRefIds())
                    .in(CollUtil.isNotEmpty(f.getPingcodes()), "source_ref_id", f.getPingcodes())
                    // pingcodes 命中的必为 PingCode 来源 Clip：固定 source_type = PINGCODE（覆盖 sourceTypes 条件，避免矛盾组合）
                    .apply(CollUtil.isNotEmpty(f.getPingcodes()), "source_type = 'PINGCODE'")
                    .eq(StringUtils.hasText(f.getQualityStatus()), "quality_status", f.getQualityStatus())
                    .eq(StringUtils.hasText(f.getStandardizationStatus()), "process_status", f.getStandardizationStatus())
                    .eq(StringUtils.hasText(f.getCutSourceType()), "cut_source_type", f.getCutSourceType())
                    .in(CollUtil.isNotEmpty(f.getCutSourceIds()), "cut_source_id", f.getCutSourceIds())
                    .eq(StringUtils.hasText(f.getLifecycleStatus()), "lifecycle_status", f.getLifecycleStatus());

            // 产物类型：存在任一可用产物即命中（EXISTS 子查询，类型值走占位符防注入）
            if (CollUtil.isNotEmpty(f.getArtifactTypes())) {
                List<String> types = f.getArtifactTypes();
                StringBuilder placeholders = new StringBuilder();
                Object[] args = new Object[types.size()];
                for (int i = 0; i < types.size(); i++) {
                    if (i > 0) {
                        placeholders.append(',');
                    }
                    placeholders.append('{').append(i).append('}');
                    args[i] = types.get(i);
                }
                queryWrapper.apply("EXISTS (SELECT 1 FROM dm_artifact a WHERE a.clip_id = dm_clip.id AND a.deleted = 0"
                        + " AND a.status = 'AVAILABLE' AND a.artifact_type IN (" + placeholders + "))", args);
            }

            // 送标状态：true=已送标（label_status 非空对象），false=未送标（label_status 为空对象）
            if (f.getLabelingStatus() != null) {
                if (f.getLabelingStatus()) {
                    queryWrapper.apply("label_status <> '{}'::jsonb");
                } else {
                    queryWrapper.apply("label_status = '{}'::jsonb");
                }
            }

            // 数据集收录状态：是否收录在任一数据集版本的条目 clip 中
            if (f.getDatasetStatus() != null) {
                String sub = "SELECT item_ref_id FROM dm_dataset_item WHERE item_type = 'CLIP' AND deleted = 0";
                if (f.getDatasetStatus()) {
                    queryWrapper.inSql("id", sub);
                } else {
                    queryWrapper.notInSql("id", sub);
                }
            }

            // 标注项目过滤（OR 关系）：no_label = 未送标，其他值 = 该任务类型已送标（与 selectPage 同口径）
            if (CollUtil.isNotEmpty(f.getTaskTypeList())) {
                boolean includeNone = f.getTaskTypeList().stream()
                        .anyMatch(LABEL_TASK_TYPE_NONE::equalsIgnoreCase);
                List<String> concreteTypes = f.getTaskTypeList().stream()
                        .filter(taskType -> !LABEL_TASK_TYPE_NONE.equalsIgnoreCase(taskType))
                        .toList();
                queryWrapper.and(w -> {
                    if (includeNone) {
                        w.apply("label_status = '{}'::jsonb");
                    }
                    for (int i = 0; i < concreteTypes.size(); i++) {
                        if (includeNone || i > 0) {
                            w.or();
                        }
                        w.apply("jsonb_exists(label_status, {0})", concreteTypes.get(i));
                    }
                });
            }
        }

        // 采集时间范围（Clip 采集开始时间）
        ClipSearchExportReqVO.TimeRange collectTime = reqVO.getCollectTime();
        if (collectTime != null) {
            queryWrapper.ge(collectTime.startDateTime() != null, "start_time", collectTime.startDateTime())
                    .le(collectTime.endDateTime() != null, "start_time", collectTime.endDateTime());
        }

        return queryWrapper;
    }

    /** 追加参数并返回其 {n} 占位符：下标由追加后的列表大小派生，占位符与参数顺序天然对齐 */
    private static String nextPlaceholder(List<Object> args, Object value) {
        args.add(value);
        return "{" + (args.size() - 1) + "}";
    }

    /** 把字符串值列表逐个追加为参数，返回逗号分隔的占位符串（顺序与追加顺序一致） */
    private static String joinPlaceholders(List<String> values, List<Object> args) {
        StringBuilder placeholders = new StringBuilder();
        for (String value : values) {
            if (!placeholders.isEmpty()) {
                placeholders.append(',');
            }
            placeholders.append(nextPlaceholder(args, value));
        }
        return placeholders.toString();
    }

    default Long selectCountByProcessStatus(String status) {
        return selectCount(new LambdaQueryWrapperX<ClipDO>()
                .eq(ClipDO::getProcessStatus, status));
    }

    /**
     * 按质检状态分组统计，返回 status -> count 的 Map（一条 GROUP BY SQL）
     */
    default Map<String, Long> selectCountGroupByQualityStatus() {
        return selectCountGroupByColumn("quality_status");
    }

    /**
     * 按生命周期状态分组统计，返回 status -> count 的 Map（一条 GROUP BY SQL）
     */
    default Map<String, Long> selectCountGroupByLifecycleStatus() {
        return selectCountGroupByColumn("lifecycle_status");
    }

    /**
     * 通用单列 GROUP BY 统计，返回 columnValue -> count
     */
    default Map<String, Long> selectCountGroupByColumn(String column) {
        QueryWrapper<ClipDO> wrapper = new QueryWrapper<>();
        wrapper.select(column + " AS status", "COUNT(*) AS cnt")
                .groupBy(column);
        List<Map<String, Object>> rows = selectMaps(wrapper);
        if (rows == null || rows.isEmpty()) {
            return Collections.emptyMap();
        }
        Map<String, Long> result = new HashMap<>();
        for (Map<String, Object> row : rows) {
            Object status = row.get("status");
            Object cnt = row.get("cnt");
            if (status == null || cnt == null) {
                continue;
            }
            result.put(String.valueOf(status), ((Number) cnt).longValue());
        }
        return result;
    }

    default Long selectCountByCreateTimeGe(LocalDateTime createTime) {
        return selectCount(new LambdaQueryWrapperX<ClipDO>()
                .ge(ClipDO::getCreateTime, createTime));
    }

    /**
     * 按 PingCode ID（source_ref_id）集合批量查询，固定限定 source_type = PINGCODE 以命中索引；
     * 只查接口所需列，避免拉取 metadata 等大字段
     */
    default List<ClipDO> selectListByPingCodeNos(Collection<String> pingCodeNos) {
        if (pingCodeNos == null || pingCodeNos.isEmpty()) {
            return Collections.emptyList();
        }
        return selectList(new LambdaQueryWrapperX<ClipDO>()
                .select(ClipDO::getClipNo, ClipDO::getClipPath, ClipDO::getSourceType,
                        ClipDO::getSourceRefId, ClipDO::getCutSourceType, ClipDO::getCutSourceId,
                        ClipDO::getVehicleId, ClipDO::getDurationSec, ClipDO::getQualityStatus,
                        ClipDO::getProcessStatus, ClipDO::getLabelStatus)
                .eq(ClipDO::getSourceType, ClipSourceTypeEnum.PINGCODE.getType())
                .in(ClipDO::getSourceRefId, pingCodeNos));
    }

    /**
     * 按 clipNo 集合批量查询
     */
    default List<ClipDO> selectListByClipNos(Collection<String> clipNos) {
        if (clipNos == null || clipNos.isEmpty()) {
            return Collections.emptyList();
        }
        return selectList(new LambdaQueryWrapperX<ClipDO>()
                .in(ClipDO::getClipNo, clipNos));
    }

    /**
     * 批量查询与 PingCode 切片时间重叠的日常采集 clip id（送标数据集剔除用）。
     * EXISTS 子查询按 vehicle_id 命中 idx_clip_vehicle 索引，PingCode 切片每车稀疏，代价可控
     */
    @Select("<script>" +
            "SELECT c.id FROM dm_clip c " +
            "WHERE c.deleted = 0 AND c.source_type = 'COLLECTION' " +
            "AND c.id IN <foreach collection='clipIds' item='id' open='(' separator=',' close=')'>#{id}</foreach> " +
            "AND EXISTS (SELECT 1 FROM dm_clip pc " +
            "            WHERE pc.deleted = 0 AND pc.source_type = 'PINGCODE' " +
            "            AND pc.vehicle_id = c.vehicle_id " +
            "            AND pc.start_time_ns &lt; c.end_time_ns " +
            "            AND pc.end_time_ns &gt; c.start_time_ns) " +
            "</script>")
    List<Long> selectOverlappedCollectionClipIds(@Param("clipIds") Collection<Long> clipIds);

    /**
     * 标准化触发兜底扫描：创建时间早于 olderThan 仍为 SEGMENTED 且存在可用 raw_segment 产物的 clip。
     * 自定义 SQL 走 @TenantIgnore 跨租户扫描，租户过滤由调用方逐条注入上下文
     */
    @Select("SELECT c.* FROM dm_clip c " +
            "JOIN dm_artifact a ON a.clip_id = c.id AND a.artifact_type = 'clip.raw_segment' " +
            "     AND a.status = 'AVAILABLE' AND a.deleted = 0 " +
            "WHERE c.process_status = 'SEGMENTED' AND c.deleted = 0 AND c.create_time < #{olderThan} " +
            "ORDER BY c.id " +
            "LIMIT #{limit}")
    List<ClipDO> selectStandardizeRecoveryClips(@Param("olderThan") LocalDateTime olderThan,
                                                @Param("limit") Integer limit);

    /**
     * 标注回传：合并更新 label_status 的 {taskType} 明细 status。
     * jsonb_set 在数据库端对每行原子读改写，|| 保留该 taskType 明细已有键（如 gtPath/deliveryDate）；
     * clipNo 无匹配行时影响 0 行自然跳过。
     */
    @Update("UPDATE dm_clip " +
            "SET label_status = jsonb_set(COALESCE(label_status, '{}'::jsonb), " +
            "                            ARRAY[#{taskType}::text], " +
            "                            COALESCE(label_status -> #{taskType}::text, '{}'::jsonb) " +
            "                              || jsonb_build_object('status', #{labelStatus}::int), " +
            "                            true), " +
            "    update_time = NOW() " +
            "WHERE clip_no = #{clipNo} AND deleted = 0")
    int updateLabelStatusByClipNo(@Param("clipNo") String clipNo,
                                  @Param("taskType") String taskType,
                                  @Param("labelStatus") Integer labelStatus);

    /**
     * 按 clipNo 批量删除 label_status 中的 {taskType} 键。
     * `-` 操作符在数据库端原子删除（jsonb_exists 过滤后仅命中含该键的行，其余行 update_time 不动，天然幂等）；
     * clipNo 无匹配行时影响 0 行自然跳过。删除后 label_status 为空对象即视为未送标，与查询口径一致。
     */
    @Update("<script>" +
            "UPDATE dm_clip " +
            "SET label_status = COALESCE(label_status, '{}'::jsonb) - #{taskType}::text, " +
            "    update_time = NOW() " +
            "WHERE deleted = 0 AND jsonb_exists(label_status, #{taskType}::text) AND clip_no IN " +
            "<foreach collection='clipNos' item='clipNo' open='(' separator=',' close=')'>#{clipNo}</foreach>" +
            "</script>")
    int deleteLabelStatusKeyByClipNos(@Param("clipNos") List<String> clipNos,
                                      @Param("taskType") String taskType);

    /**
     * 按 clipId（主键）批量删除 label_status 中的 {taskType} 键。
     * `-` 操作符在数据库端原子删除（jsonb_exists 过滤后仅命中含该键的行，其余行 update_time 不动，天然幂等）；
     * clipId 无匹配行时影响 0 行自然跳过。删除后 label_status 为空对象即视为未送标，与查询口径一致。
     */
    @Update("<script>" +
            "UPDATE dm_clip " +
            "SET label_status = COALESCE(label_status, '{}'::jsonb) - #{taskType}::text, " +
            "    update_time = NOW() " +
            "WHERE deleted = 0 AND jsonb_exists(label_status, #{taskType}::text) AND id IN " +
            "<foreach collection='clipIds' item='clipId' open='(' separator=',' close=')'>#{clipId}</foreach>" +
            "</script>")
    int deleteLabelStatusKeyByClipIds(@Param("clipIds") List<Long> clipIds,
                                      @Param("taskType") String taskType);

    /**
     * GT 验收导出回写：批量合并 gtPath/deliveryDate/gtUsage 到 label_status 的 {taskType} 明细。
     * jsonb_set 在数据库端对每行原子读改写（保留该 taskType 明细下原有键，如 status）。
     * 注意：jsonb_set 要求路径中除最后一级外的所有层级必须已存在，否则原样返回 target——
     * 因此这里只用单级路径 ARRAY[{taskType}]，整个明细对象用 || 合并后再塞回去，
     * 不能写成 ARRAY[taskType, 'gtPath']，否则 {taskType} 尚不存在时三个字段全部写不进去。
     * 空值防护：CASE 中 NULLIF(BTRIM(x), '') 把 NULL 和空白串都视为“没传”，不进入 jsonb_build_object，
     * 再由 jsonb_strip_nulls 兜底剔除；|| 只覆盖本次非空的键，其余旧键原样保留；
     * WHERE 再兜一层三字段全空则不命中行，既不更新 label_status 也不动 update_time。
     * STRICT NULL 防护：outer jsonb_set 的四个参数均不可能为 SQL NULL——
     * target 用 COALESCE(label_status, '{}')，new_value 由两个非空 jsonb 的 || 得到，create_missing 恒 true，
     * 因此任何入参组合下 label_status 都不会被写成 NULL，最差情况是保持原值；
     * 也不会凭空建出空对象（全空行被 WHERE 排除）。clipNo 无匹配行影响 0 行自然跳过。
     * item 的 key：clipNo / gtPath / deliveryDate / gtUsage（均可为 null，服务层已把空串归一为 null）
     */
    @Update("<script>" +
            "UPDATE dm_clip " +
            "SET label_status = jsonb_set(COALESCE(label_status, '{}'::jsonb), " +
            "                           ARRAY[#{taskType}::text], " +
            "                           COALESCE(label_status -> #{taskType}::text, '{}'::jsonb) || " +
            "                           jsonb_strip_nulls(jsonb_build_object(" +
            "                               'gtPath', CASE WHEN NULLIF(BTRIM(v.gt_path), '') IS NOT NULL THEN to_jsonb(BTRIM(v.gt_path)) END, " +
            "                               'deliveryDate', CASE WHEN NULLIF(BTRIM(v.delivery_date), '') IS NOT NULL THEN to_jsonb(BTRIM(v.delivery_date)) END, " +
            "                               'gtUsage', CASE WHEN NULLIF(BTRIM(v.gt_usage), '') IS NOT NULL THEN to_jsonb(BTRIM(v.gt_usage)) END)), " +
            "                           true), " +
            "    update_time = NOW() " +
            "FROM (VALUES " +
            "<foreach collection='items' item='item' separator=','>" +
            "(#{item.clipNo}::varchar, #{item.gtPath}::varchar, #{item.deliveryDate}::varchar, #{item.gtUsage}::varchar)" +
            "</foreach>" +
            ") AS v(clip_no, gt_path, delivery_date, gt_usage) " +
            "WHERE dm_clip.clip_no = v.clip_no AND dm_clip.deleted = 0 " +
            "  AND (NULLIF(BTRIM(v.gt_path), '') IS NOT NULL " +
            "       OR NULLIF(BTRIM(v.delivery_date), '') IS NOT NULL " +
            "       OR NULLIF(BTRIM(v.gt_usage), '') IS NOT NULL) " +
            "</script>")
    int updateGtExportInfo(@Param("taskType") String taskType,
                           @Param("items") List<Map<String, String>> items);

    /**
     * 驼峰命名转下划线命名
     */
    static String camelToUnderscore(String camel) {
        if (camel == null || camel.isEmpty()) {
            return camel;
        }
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < camel.length(); i++) {
            char c = camel.charAt(i);
            if (Character.isUpperCase(c)) {
                if (i > 0) {
                    sb.append('_');
                }
                sb.append(Character.toLowerCase(c));
            } else {
                sb.append(c);
            }
        }
        return sb.toString();
    }

}
