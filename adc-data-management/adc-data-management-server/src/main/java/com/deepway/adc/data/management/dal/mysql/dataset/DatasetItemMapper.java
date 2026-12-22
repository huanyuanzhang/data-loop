package com.deepway.adc.data.management.dal.mysql.dataset;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetItemPageReqVO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetItemDO;
import com.deepway.adc.data.management.enums.dataset.DatasetItemTypeEnum;
import com.deepway.adc.data.management.framework.rpc.simulation.SimPreheatClipPageResp;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.mybatis.core.mapper.BaseMapperX;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;
import org.springframework.util.CollectionUtils;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.Collection;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 数据集条目 Mapper
 */
@Mapper
public interface DatasetItemMapper extends BaseMapperX<DatasetItemDO> {

    Set<String> ALLOWED_SORT_FIELDS = new HashSet<>(Arrays.asList(
            "id", "itemType", "itemRefId", "itemNo", "status", "createTime"
    ));

    default PageResult<DatasetItemDO> selectPage(DatasetItemPageReqVO reqVO) {
        QueryWrapper<DatasetItemDO> queryWrapper = new QueryWrapper<>();
        queryWrapper.eq(reqVO.getDatasetId() != null, "dataset_id", reqVO.getDatasetId())
                .eq(reqVO.getVersionId() != null, "version_id", reqVO.getVersionId())
                .eq(StringUtils.hasText(reqVO.getItemType()), "item_type", reqVO.getItemType())
                .eq(StringUtils.hasText(reqVO.getStatus()), "status", reqVO.getStatus())
                .like(StringUtils.hasText(reqVO.getItemNo()), "item_no", reqVO.getItemNo());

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

    static String camelToUnderscore(String camel) {
        StringBuilder sb = new StringBuilder();
        for (char c : camel.toCharArray()) {
            if (Character.isUpperCase(c)) {
                sb.append('_').append(Character.toLowerCase(c));
            } else {
                sb.append(c);
            }
        }
        return sb.toString();
    }

    default List<DatasetItemDO> selectListByVersionId(Long versionId) {
        return selectList(new LambdaQueryWrapper<DatasetItemDO>()
                .eq(DatasetItemDO::getVersionId, versionId)
                .orderByAsc(DatasetItemDO::getId));
    }

    /**
     * Keyset 游标分页查询版本下 CLIP 条目（按 id 升序），大数据量分批遍历，避免 OFFSET 深翻页问题。
     *
     * @param versionId 版本 ID
     * @param cursor    上一批最后一条的 itemId，首页传 0 或 null
     * @param limit     每批条数
     */
    default List<DatasetItemDO> selectClipListByVersionId(Long versionId, Long cursor, int limit) {
        return selectClipListByVersionId(versionId, cursor, limit, null);
    }

    default List<DatasetItemDO> selectClipListByVersionId(Long versionId, Long cursor, int limit,
                                                          Collection<Long> clipIdList) {
        return selectClipListByVersionId(versionId, cursor, limit, clipIdList, null);
    }

    /**
     * Keyset 游标分页查询版本下 CLIP 条目（按 id 升序）；
     * createTimeAfter 非空时仅返回条目创建时间晚于该时间的条目，用于取「当前版本相对上一版本新增的条目」
     * （上一版本发布时条目已复制并沿用原 create_time，只有发布后新加入的条目 create_time 更晚）
     *
     * @param versionId       版本 ID
     * @param cursor          上一批最后一条的 itemId，首页传 0 或 null
     * @param limit           每批条数
     * @param clipIdList      仅查询指定 clipId（dm_clip.id）范围，可为空
     * @param createTimeAfter 条目创建时间下限（上一版本发布时间），为空时不限制
     */
    default List<DatasetItemDO> selectClipListByVersionId(Long versionId, Long cursor, int limit,
                                                          Collection<Long> clipIdList, LocalDateTime createTimeAfter) {
        LambdaQueryWrapper<DatasetItemDO> wrapper = new LambdaQueryWrapper<DatasetItemDO>()
                .eq(DatasetItemDO::getVersionId, versionId)
                .eq(DatasetItemDO::getItemType, DatasetItemTypeEnum.CLIP.getType())
                .orderByAsc(DatasetItemDO::getId)
                .last("LIMIT " + limit);
        if (cursor != null && cursor > 0) {
            wrapper.gt(DatasetItemDO::getId, cursor);
        }
        if (!CollectionUtils.isEmpty(clipIdList)) {
            // 入参是 clipId（dm_clip.id），对应 dataset_item.item_ref_id，不是条目自身 id
            wrapper.in(DatasetItemDO::getItemRefId, clipIdList);
        }
        if (createTimeAfter != null) {
            wrapper.gt(DatasetItemDO::getCreateTime, createTimeAfter);
        }
        return selectList(wrapper);
    }

    /**
     * Keyset 分页查询版本下条目（按 id 升序），适合大数据量分批遍历，避免 OFFSET 深翻页性能问题。
     *
     * @param versionId 版本 ID
     * @param lastId    上一批最后一条 ID，首屏传 0 或 null
     * @param limit     每批条数
     */
    default List<DatasetItemDO> selectPageByVersionId(Long versionId, Long lastId, int limit) {
        LambdaQueryWrapper<DatasetItemDO> wrapper = new LambdaQueryWrapper<DatasetItemDO>()
                .eq(DatasetItemDO::getVersionId, versionId)
                .orderByAsc(DatasetItemDO::getId)
                .last("LIMIT " + limit);
        if (lastId != null && lastId > 0) {
            wrapper.gt(DatasetItemDO::getId, lastId);
        }
        return selectList(wrapper);
    }

    default DatasetItemDO selectByVersionIdAndItemRefId(Long versionId, Long itemRefId) {
        return selectOne(new LambdaQueryWrapper<DatasetItemDO>()
                .eq(DatasetItemDO::getVersionId, versionId)
                .eq(DatasetItemDO::getItemRefId, itemRefId));
    }

    /**
     * 未同步判定行：itemId 游标、itemNo=clipNo、resolvedUri 为规范化源路径
     */
    @lombok.Data
    class WithoutRecordRow {

        private Long itemId;

        private String itemNo;

        private String resolvedUri;
    }

    /**
     * 未同步 Clip 清单（SQL 侧过滤 + keyset 游标）：dm_dataset_item 为主表，
     * NOT EXISTS 命中明细表 SUCCEEDED 记录（clip_no + 规范化 storage_uri 双条件）的条目被滤除，
     * 每页全是「无记录」条目，游标为条目 id。
     * 规范化表达式必须与 Java 侧 StoragePathUtil.normalizeDirectory 严格一致：
     * btrim -> '^bos://' 替换为 'bos:/'（仅一次）-> 去尾斜杠后补单个 '/'（目录口径），改动任何一侧必须同步另一侧。
     */
    @Select("<script>" +
            "SELECT i.id AS itemId, i.item_no AS itemNo, " +
            "regexp_replace(regexp_replace(btrim(COALESCE(NULLIF(btrim(i.storage_uri), ''), c.clip_path)), '^bos://', 'bos:/'), '/+$', '') || '/' AS resolvedUri " +
            "FROM dm_dataset_item i " +
            "LEFT JOIN dm_clip c ON c.id = i.item_ref_id AND c.deleted = 0 " +
            "WHERE i.version_id = #{versionId} AND i.item_type = 'CLIP' AND i.deleted = 0 " +
            "AND COALESCE(NULLIF(btrim(i.storage_uri), ''), c.clip_path) IS NOT NULL " +
            "<if test='cursor != null and cursor > 0'>" +
            "AND i.id &gt; #{cursor} " +
            "</if>" +
            "<if test='itemNos != null and itemNos.size() > 0'>" +
            "AND i.item_no IN <foreach collection='itemNos' item='no' open='(' separator=',' close=')'>#{no}</foreach> " +
            "</if>" +
            "AND NOT EXISTS (" +
            "SELECT 1 FROM dm_dataset_sync_clip s " +
            "WHERE s.tenant_id = #{tenantId} AND s.target_region = #{targetRegion} " +
            "AND s.status = 'SUCCEEDED' AND s.deleted = 0 " +
            "AND s.clip_no = i.item_no " +
            "AND s.source_uri = regexp_replace(regexp_replace(btrim(COALESCE(NULLIF(btrim(i.storage_uri), ''), c.clip_path)), '^bos://', 'bos:/'), '/+$', '') || '/') " +
            "ORDER BY i.id " +
            "LIMIT #{limit}" +
            "</script>")
    List<WithoutRecordRow> selectClipsWithoutRecord(@Param("tenantId") Long tenantId,
                                                    @Param("targetRegion") String targetRegion,
                                                    @Param("versionId") Long versionId,
                                                    @Param("cursor") Long cursor,
                                                    @Param("itemNos") Collection<String> itemNos,
                                                    @Param("limit") int limit);

    /**
     * Keyset 分页查询版本下 CLIP 条目，可按 item_no 集合过滤（未同步判定接口的指定清单模式），
     * 游标为条目自身 id
     */
    default List<DatasetItemDO> selectClipListByVersionIdAndItemNos(Long versionId, Long cursor, int limit,
                                                                    Collection<String> itemNos) {
        LambdaQueryWrapper<DatasetItemDO> wrapper = new LambdaQueryWrapper<DatasetItemDO>()
                .eq(DatasetItemDO::getVersionId, versionId)
                .eq(DatasetItemDO::getItemType, DatasetItemTypeEnum.CLIP.getType())
                .orderByAsc(DatasetItemDO::getId)
                .last("LIMIT " + limit);
        if (cursor != null && cursor > 0) {
            wrapper.gt(DatasetItemDO::getId, cursor);
        }
        if (itemNos != null && !itemNos.isEmpty()) {
            wrapper.in(DatasetItemDO::getItemNo, itemNos);
        }
        return selectList(wrapper);
    }

    default List<DatasetItemDO> selectListByVersionIdAndItemNos(Long versionId, Collection<String> itemNos) {
        if (itemNos == null || itemNos.isEmpty()) {
            return java.util.Collections.emptyList();
        }
        return selectList(new LambdaQueryWrapper<DatasetItemDO>()
                .eq(DatasetItemDO::getVersionId, versionId)
                .in(DatasetItemDO::getItemNo, itemNos));
    }

    /**
     * 将源版本的全部未删除条目复制到新版本（INSERT...SELECT，单条 SQL 完成，适合大数据集）。
     * 同数据集内复制，preheat_status / gt_preheat_status 一并沿用源条目值（预热结果跟随数据集内容）
     *
     * @param sourceVersionId 源版本 ID
     * @param newVersionId    目标版本 ID
     * @return 复制的行数
     */
    @Insert("INSERT INTO dm_dataset_item " +
            "(dataset_id, version_id, item_type, item_ref_id, item_no, status, " +
            " item_checksum, payload, storage_uri, item_size_bytes, pt, preheat_status, gt_preheat_status, creator, create_time, update_time, deleted) " +
            "SELECT dataset_id, #{newVersionId}, item_type, item_ref_id, item_no, status, " +
            "       item_checksum, payload, storage_uri, item_size_bytes, pt, preheat_status, gt_preheat_status, creator, create_time, update_time, 0 " +
            "FROM dm_dataset_item WHERE version_id = #{sourceVersionId} AND deleted = 0")
    int copyItemsByVersionId(@Param("sourceVersionId") Long sourceVersionId,
                             @Param("newVersionId") Long newVersionId);

    /**
     * 版本发布时回填条目发布日期 pt（yyyyMMdd）；已有 pt 的条目（复制自已发布版本）不覆盖
     */
    @Update("UPDATE dm_dataset_item SET pt = #{pt} " +
            "WHERE version_id = #{versionId} AND deleted = 0 AND (pt IS NULL OR pt = '')")
    int updatePtByVersionId(@Param("versionId") Long versionId, @Param("pt") String pt);
    /**
     * 统计版本下未删除条目数
     */
    @Select("SELECT COUNT(*) FROM dm_dataset_item WHERE version_id = #{versionId} AND deleted = 0")
    int countByVersionId(@Param("versionId") Long versionId);

    /**
     * 单条 INSERT 的最大行数：每行 13 个绑定参数，PG 单语句参数上限 65535（约 5000 行），
     * 取 2000 留出安全余量，超限由 insertBatchIgnoreConflict 自动分批
     */
    int INSERT_MAX_ROWS_PER_BATCH = 2000;

    /**
     * 批量插入条目，唯一约束冲突时跳过（PostgreSQL ON CONFLICT DO NOTHING）。
     * 相比逐条 insert + catch DuplicateKeyException：冲突不会导致事务 aborted，
     * 返回实际插入行数
     *
     * @return 实际插入的行数
     */
    default int insertBatchIgnoreConflict(List<DatasetItemDO> items) {
        if (items == null || items.isEmpty()) {
            return 0;
        }
        if (items.size() <= INSERT_MAX_ROWS_PER_BATCH) {
            return insertBatchIgnoreConflictOnce(items);
        }
        int total = 0;
        for (int i = 0; i < items.size(); i += INSERT_MAX_ROWS_PER_BATCH) {
            total += insertBatchIgnoreConflictOnce(
                    items.subList(i, Math.min(i + INSERT_MAX_ROWS_PER_BATCH, items.size())));
        }
        return total;
    }

    @Insert("<script>" +
            "INSERT INTO dm_dataset_item " +
            "(dataset_id, version_id, item_type, item_ref_id, item_no, status, " +
            " item_checksum, payload, storage_uri, item_size_bytes, creator, create_time, deleted) VALUES " +
            "<foreach collection='items' item='it' separator=','>" +
            "(#{it.datasetId}, #{it.versionId}, #{it.itemType}, #{it.itemRefId}, #{it.itemNo}, " +
            " #{it.status}, #{it.itemChecksum}, #{it.payload}, #{it.storageUri}, " +
            " #{it.itemSizeBytes}, #{it.creator}, NOW(), 0)" +
            "</foreach>" +
            " ON CONFLICT DO NOTHING" +
            "</script>")
    int insertBatchIgnoreConflictOnce(@Param("items") List<DatasetItemDO> items);

    /**
     * 按 CLIP 条目引用的 clip ID（item_ref_id）批量合并交付日期到 payload.delivery_date
     * （jsonb_set 保留 payload 中其他键）。新插入与版本内已存在的条目统一更新；无匹配行时影响 0 行。
     */
    @Update("<script>" +
            "UPDATE dm_dataset_item " +
            "SET payload = jsonb_set(COALESCE(payload, '{}'::jsonb), " +
            "                       '{delivery_date}', to_jsonb(#{deliveryDate}::varchar), true), " +
            "    update_time = NOW() " +
            "WHERE version_id = #{versionId} AND deleted = 0 " +
            "  AND item_type = 'CLIP' AND item_ref_id IN " +
            "<foreach collection='clipIds' item='clipId' open='(' separator=',' close=')'>" +
            "#{clipId}" +
            "</foreach>" +
            "</script>")
    int updateDeliveryDate(@Param("versionId") Long versionId,
                           @Param("deliveryDate") String deliveryDate,
                           @Param("clipIds") List<Long> clipIds);

    /**
     * 触发预热时仅初始化尚无预热状态的 CLIP 条目（复制继承的已有状态保留，由同步任务按需刷新）
     */
    @Update("UPDATE dm_dataset_item SET preheat_status = #{status}, update_time = NOW() " +
            "WHERE version_id = #{versionId} AND deleted = 0 AND item_type = 'CLIP' " +
            "AND preheat_status IS NULL")
    int updatePreheatStatusByVersionId(@Param("versionId") Long versionId,
                                       @Param("status") String status);

    /**
     * 按条目 ID 分组批量回写 clip 预热状态（同一状态一批，避免逐行 UPDATE）
     */
    @Update("<script>" +
            "UPDATE dm_dataset_item SET preheat_status = #{status}, update_time = NOW() " +
            "WHERE deleted = 0 AND id IN " +
            "<foreach collection='itemIds' item='id' open='(' separator=',' close=')'>#{id}</foreach>" +
            "</script>")
    int updatePreheatStatusByItemIds(@Param("itemIds") List<Long> itemIds,
                                     @Param("status") String status);

    /**
     * 批量回写 GT 预热状态（整列覆盖，按条目聚合为 jsonb_build_object；
     * gt_preheat_status 仅由预热同步任务单写方维护，无并发覆盖风险）。
     * 只传 gt 列表非空的条目；gt 为空（无 GT 绑定）的条目保持本地原值
     */
    @Update("<script>" +
            "UPDATE dm_dataset_item d " +
            "SET gt_preheat_status = v.gt, update_time = NOW() " +
            "FROM (VALUES " +
            "<foreach collection='items' item='it' separator=','>" +
            "(#{it.itemId}::bigint, jsonb_build_object(" +
            "<foreach collection='it.gtList' item='g' separator=','>" +
            "#{g.labelType,jdbcType=VARCHAR}::text, " +
            "jsonb_strip_nulls(jsonb_build_object('status', #{g.status,jdbcType=VARCHAR}::text, " +
            "'error', NULLIF(#{g.error,jdbcType=VARCHAR}::text, '')))" +
            "</foreach>" +
            "))" +
            "</foreach>" +
            ") AS v(item_id, gt) " +
            "WHERE d.id = v.item_id" +
            "</script>")
    int updateGtPreheatStatusBatch(@Param("items") List<SimPreheatClipPageResp.Item> items);
}
