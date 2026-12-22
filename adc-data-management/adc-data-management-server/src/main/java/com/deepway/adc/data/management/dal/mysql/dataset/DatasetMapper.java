package com.deepway.adc.data.management.dal.mysql.dataset;

import cn.hutool.core.collection.CollUtil;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetPageReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetSimplePageReqVO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetDO;
import com.deepway.adc.data.management.enums.dataset.DatasetSourceTypeEnum;
import com.deepway.adc.data.management.enums.dataset.DatasetStatusEnum;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.mybatis.core.mapper.BaseMapperX;
import org.apache.ibatis.annotations.Mapper;
import org.springframework.util.StringUtils;

import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 数据集 Mapper
 */
@Mapper
public interface DatasetMapper extends BaseMapperX<DatasetDO> {

    Set<String> ALLOWED_SORT_FIELDS = new HashSet<>(Arrays.asList(
            "id", "datasetNo", "name", "datasetType", "usageType",
            "sourceType", "taskType", "status", "visibility", "createTime", "updateTime"
    ));

    default PageResult<DatasetDO> selectPage(DatasetPageReqVO reqVO) {
        QueryWrapper<DatasetDO> queryWrapper = new QueryWrapper<>();
        queryWrapper.like(StringUtils.hasText(reqVO.getDatasetNo()), "dataset_no", reqVO.getDatasetNo())
                .like(StringUtils.hasText(reqVO.getName()), "name", reqVO.getName())
                .eq(StringUtils.hasText(reqVO.getDatasetType()), "dataset_type", reqVO.getDatasetType())
                .eq(StringUtils.hasText(reqVO.getUsageType()), "usage_type", reqVO.getUsageType())
                .eq(StringUtils.hasText(reqVO.getSourceType()), "source_type", reqVO.getSourceType());
        // taskTypeList 多选优先，taskType 单选兼容旧版本
        if (CollUtil.isNotEmpty(reqVO.getTaskTypeList())) {
            queryWrapper.in("task_type", reqVO.getTaskTypeList());
        } else {
            queryWrapper.eq(StringUtils.hasText(reqVO.getTaskType()), "task_type", reqVO.getTaskType());
        }
        queryWrapper.eq(StringUtils.hasText(reqVO.getStatus()), "status", reqVO.getStatus())
                .eq(StringUtils.hasText(reqVO.getCreator()), "creator", reqVO.getCreator());

        // 最新版本预热状态过滤：EXISTS 关联 dm_dataset_version 的 latest_version_id
        if (StringUtils.hasText(reqVO.getPreheatStatus())) {
            queryWrapper.apply(
                    "EXISTS (SELECT 1 FROM dm_dataset_version v WHERE v.id = latest_version_id "
                            + "AND v.preheat_status = {0} AND v.deleted = 0)",
                    reqVO.getPreheatStatus());
        }

        // 关键字：名称 / 数据集编号任一命中（OR 嵌套，不影响其他 AND 条件）
        if (StringUtils.hasText(reqVO.getKeyword())) {
            String keyword = reqVO.getKeyword();
            queryWrapper.and(w -> w.like("name", keyword).or().like("dataset_no", keyword));
        }

        // 可见性过滤（@TenantIgnore 已关闭自动租户拦截，此处手动控制 tenant_id 以支持 PUBLIC 跨租户）
        Long tenantId = reqVO.getTenantId();
        String currentCreator = reqVO.getCurrentCreator();
        if (StringUtils.hasText(reqVO.getVisibility())) {
            queryWrapper.eq("visibility", reqVO.getVisibility());
            // TENANT / PRIVATE 仍需按租户隔离；PUBLIC 跨租户不加条件
            if (!"PUBLIC".equalsIgnoreCase(reqVO.getVisibility()) && tenantId != null) {
                queryWrapper.eq("tenant_id", tenantId);
            }
            // PRIVATE 仅创建者本人可见
            if ("PRIVATE".equalsIgnoreCase(reqVO.getVisibility()) && StringUtils.hasText(currentCreator)) {
                queryWrapper.eq("creator", currentCreator);
            }
        } else {
            queryWrapper.and(w -> {
                // TENANT：同租户可见
                if (tenantId != null) {
                    w.or(q -> q.eq("visibility", "TENANT").eq("tenant_id", tenantId));
                }
                // PUBLIC：跨租户可见
                w.or(q -> q.eq("visibility", "PUBLIC"));
                // PRIVATE：仅创建者本人可见
                if (StringUtils.hasText(currentCreator)) {
                    w.or(q -> q.eq("visibility", "PRIVATE").eq("creator", currentCreator));
                }
            });
        }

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

    default DatasetDO selectByDatasetNo(String datasetNo) {
        return selectOne(new LambdaQueryWrapper<DatasetDO>()
                .eq(DatasetDO::getDatasetNo, datasetNo));
    }

    default DatasetDO selectByName(String name) {
        return selectOne(new LambdaQueryWrapper<DatasetDO>()
                .eq(DatasetDO::getName, name));
    }

    default DatasetDO selectBySource(String sourceType, String sourceRefId) {
        return selectOne(new LambdaQueryWrapper<DatasetDO>()
                .eq(DatasetDO::getSourceType, sourceType)
                .eq(DatasetDO::getSourceRefId, sourceRefId)
                .last("limit 1"));
    }

    /**
     * 批量查询多个挖掘任务绑定的数据集（sourceType=MINING, sourceRefId in miningTaskIds）
     */
    default List<DatasetDO> selectListByMiningTaskIds(java.util.Collection<String> miningTaskIds) {
        if (miningTaskIds == null || miningTaskIds.isEmpty()) {
            return List.of();
        }
        return selectList(new LambdaQueryWrapper<DatasetDO>()
                .eq(DatasetDO::getSourceType, DatasetSourceTypeEnum.MINING.getType())
                .in(DatasetDO::getSourceRefId, miningTaskIds)
                .orderByDesc(DatasetDO::getId));
    }

    /**
     * 查询所有已绑定数据集的挖掘任务 sourceRefId（sourceType=MINING）
     */
    default List<String> selectBoundMiningTaskIds() {
        List<DatasetDO> list = selectList(new LambdaQueryWrapper<DatasetDO>()
                .select(DatasetDO::getSourceRefId)
                .eq(DatasetDO::getSourceType, DatasetSourceTypeEnum.MINING.getType()));
        return list.stream()
                .map(DatasetDO::getSourceRefId)
                .filter(StringUtils::hasText)
                .distinct()
                .collect(java.util.stream.Collectors.toList());
    }

    /**
     * 查询可加入的候选数据集：ACTIVE 状态且来源为人工（MANUAL）或挖掘（MINING）
     */
    default List<DatasetDO> selectJoinCandidates(String datasetType) {
        return selectList(new LambdaQueryWrapper<DatasetDO>()
                .eq(DatasetDO::getStatus, DatasetStatusEnum.ACTIVE.getStatus())
                .in(DatasetDO::getSourceType,
                        DatasetSourceTypeEnum.MANUAL.getType(),
                        DatasetSourceTypeEnum.MINING.getType())
                .eq(StringUtils.hasText(datasetType), DatasetDO::getDatasetType, datasetType)
                .orderByDesc(DatasetDO::getId));
    }

    /**
     * 按状态分组统计数据集数量（受租户拦截）
     *
     * @return status -> 数量
     */
    default Map<String, Long> selectCountGroupByStatus() {
        QueryWrapper<DatasetDO> wrapper = new QueryWrapper<>();
        wrapper.select("status", "COUNT(*) AS cnt").groupBy("status");
        Map<String, Long> result = new HashMap<>();
        for (Map<String, Object> row : selectMaps(wrapper)) {
            Object status = row.get("status");
            Object cnt = row.get("cnt");
            if (status != null && cnt != null) {
                result.put(status.toString(), ((Number) cnt).longValue());
            }
        }
        return result;
    }

    /**
     * 查询全部 GT 用途数据集（受租户拦截）
     */
    default List<DatasetDO> selectListByUsageType(String usageType) {
        return selectList(new LambdaQueryWrapper<DatasetDO>()
                .eq(DatasetDO::getUsageType, usageType));
    }

    /**
     * 按用途分页查询数据集：仅查活跃（ACTIVE）/ 冻结（LOCKED）状态，排除已归档；
     * usageType 为空查全部用途；keyword 非空时按名称 / 数据集编号模糊匹配
     */
    default PageResult<DatasetDO> selectPageByUsageAndKeyword(DatasetSimplePageReqVO reqVO) {
        LambdaQueryWrapper<DatasetDO> wrapper = new LambdaQueryWrapper<>();
        wrapper.in(DatasetDO::getStatus, List.of(
                        DatasetStatusEnum.ACTIVE.getStatus(),
                        DatasetStatusEnum.LOCKED.getStatus()))
                .eq(StringUtils.hasText(reqVO.getUsageType()), DatasetDO::getUsageType, reqVO.getUsageType());
        if (StringUtils.hasText(reqVO.getKeyword())) {
            wrapper.and(w -> w.like(DatasetDO::getName, reqVO.getKeyword())
                    .or().like(DatasetDO::getDatasetNo, reqVO.getKeyword()));
        }
        wrapper.orderByDesc(DatasetDO::getId);
        return selectPage(reqVO, wrapper);
    }

    default DatasetDO selectByUsageTypeAndTaskType(String usageType, String taskType) {
        return selectOne(new LambdaQueryWrapper<DatasetDO>()
                .eq(DatasetDO::getUsageType, usageType)
                .eq(DatasetDO::getTaskType, taskType)
                .last("limit 1"));
    }
}
