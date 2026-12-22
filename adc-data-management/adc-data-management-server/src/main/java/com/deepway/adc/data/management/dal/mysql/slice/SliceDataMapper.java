package com.deepway.adc.data.management.dal.mysql.slice;

import cn.hutool.core.collection.CollectionUtil;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.deepway.adc.data.management.controller.admin.slice.vo.SliceDataPageReqVO;
import com.deepway.adc.data.management.dal.dataobject.slice.SliceDataDO;
import com.deepway.adc.data.management.util.StoragePathUtil;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.mybatis.core.mapper.BaseMapperX;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * 切片数据 Mapper
 */
@Mapper
public interface SliceDataMapper extends BaseMapperX<SliceDataDO> {

    // 允许排序的字段白名单（驼峰命名），防止SQL注入
    Set<String> ALLOWED_SORT_FIELDS = new HashSet<>(Arrays.asList(
            "id", "sliceDataNo", "fileName", "fileType", "dataType", "size",
            "vehicleId", "collectDate", "moduleName", "startTime", "endTime",
            "durationSec", "createTime", "updateTime", "status", "qcStatus","pingCodeNo"
    ));

    default SliceDataDO selectByFilePath(String filePath) {
        // file_path 入库被 StoragePathInterceptor 规范化，比对前需按同一口径转换
        return selectOne(SliceDataDO::getFilePath, StoragePathUtil.normalize(filePath));
    }

    default SliceDataDO selectBySliceDataNo(String sliceDataNo) {
        return selectOne(SliceDataDO::getSliceDataNo, sliceDataNo);
    }

    /**
     * 条件更新状态（CAS），用于重试切clip前占位，防止并发重复触发流水线
     */
    default int casUpdateStatus(Long id, String fromStatus, String toStatus) {
        return update(null, new LambdaUpdateWrapper<SliceDataDO>()
                .eq(SliceDataDO::getId, id)
                .eq(SliceDataDO::getStatus, fromStatus)
                .set(SliceDataDO::getStatus, toStatus));
    }

    /**
     * 临时方法：查询创建时间在指定时间区间且 module_name 匹配的切片数据，按创建时间升序排列
     */
    default List<SliceDataDO> selectByCreateTimeBetweenAndModuleName(LocalDateTime createTimeAfter,
                                                                     LocalDateTime createTimeBefore,
                                                                     String moduleName) {
        return selectList(new LambdaQueryWrapper<SliceDataDO>()
                .ge(SliceDataDO::getCreateTime, createTimeAfter)
                .le(SliceDataDO::getCreateTime, createTimeBefore)
                .eq(SliceDataDO::getModuleName, moduleName)
                .orderByAsc(SliceDataDO::getCreateTime)
                .orderByAsc(SliceDataDO::getId));
    }

    /**
     * 切clip流水线触发兜底扫描：alg 模块、有 PingCode、更新时间超过 olderThan 仍为
     * created（漏触发/在途异常中断/重试耗尽）的切片；
     * 按 update_time 判断：解压完成刷新状态为 created 时同步刷新 update_time，
     * 解压耗时不影响阈值判断。配置了 L2 租户时排除（L2 不切 clip）。
     * 调用方需在 @TenantIgnore 上下文中执行
     */
    @Select("<script>" +
            "SELECT s.* FROM dm_slice_data s " +
            "WHERE s.module_name = 'alg' AND s.ping_code_no IS NOT NULL AND s.deleted = 0 " +
            "AND s.status = 'created' " +
            "AND s.update_time &lt; #{olderThan} " +
            "<if test='l2TenantId != null'>AND s.tenant_id != #{l2TenantId} </if>" +
            "ORDER BY s.id LIMIT #{limit}" +
            "</script>")
    List<SliceDataDO> selectClipPipelineRecoverySlices(@Param("olderThan") LocalDateTime olderThan,
                                                       @Param("l2TenantId") Long l2TenantId,
                                                       @Param("limit") Integer limit);

    default PageResult<SliceDataDO> selectPage(SliceDataPageReqVO reqVO) {
        // 使用QueryWrapper支持动态排序
        QueryWrapper<SliceDataDO> queryWrapper = new QueryWrapper<>();
        // 构建查询条件
        queryWrapper.like(StringUtils.hasText(reqVO.getSliceDataNo()), "slice_data_no", reqVO.getSliceDataNo())
                .eq(reqVO.getRawDataId() != null, "raw_data_id", reqVO.getRawDataId())
                .like(StringUtils.hasText(reqVO.getFileName()), "file_name", reqVO.getFileName())
                .eq(StringUtils.hasText(reqVO.getFileType()), "file_type", reqVO.getFileType())
                .eq(StringUtils.hasText(reqVO.getDataType()), "data_type", reqVO.getDataType())
                .like(StringUtils.hasText(reqVO.getVehicleId()), "vehicle_id", reqVO.getVehicleId())
                .eq(StringUtils.hasText(reqVO.getModuleName()), "module_name", reqVO.getModuleName())
                .ge(StringUtils.hasText(reqVO.getCollectDateStart()), "collect_date", reqVO.getCollectDateStart())
                .le(StringUtils.hasText(reqVO.getCollectDateEnd()), "collect_date", reqVO.getCollectDateEnd())
                .eq(StringUtils.hasText(reqVO.getQcStatus()), "qc_status", reqVO.getQcStatus())
                .eq(StringUtils.hasText(reqVO.getStatus()), "status", reqVO.getStatus())
                .eq(StringUtils.hasText(reqVO.getPingCodeId()), "ping_code_id", reqVO.getPingCodeId())
                .in(CollectionUtil.isNotEmpty(reqVO.getPingCodeNoList()), "ping_code_no", reqVO.getPingCodeNoList())
                .like(StringUtils.hasText(reqVO.getPingCodeTitle()), "ping_code_title", reqVO.getPingCodeTitle());

        // topic 精确查询：@> 包含运算符是 GIN (jsonb_path_ops) 的原生运算符，带统计信息可选对计划
        // （jsonb_path_exists 无选择率统计，planner 会误估命中率高而弃用索引；$.** 递归通配则无法提取索引条件）。
        // 两条路径 OR 覆盖 bag/ebag 两种结构，走 BitmapOr；多个 topic 为 AND 条件（metadata 需包含全部 topic）。
        // 占位符必须显式 ::text：jsonb_build_object 的参数是 variadic any，JDBC 传参时 PG 推断不出类型
        for (String topic : reqVO.getTopicList()) {
            queryWrapper.apply(
                    "(metadata_json @> jsonb_build_object('topics', jsonb_build_array(jsonb_build_object('name', {0}::text)))"
                            + " OR metadata_json @> jsonb_build_object('rosbag2_bagfile_information', "
                            + "jsonb_build_object('topics_with_message_count', "
                            + "jsonb_build_array(jsonb_build_object('topic_metadata', "
                            + "jsonb_build_object('name', {1}::text))))))",
                    topic, topic);
        }

        // 动态排序
        String sortField = reqVO.getSortField();
        String sortOrder = reqVO.getSortOrder();
        boolean hasTopicFilter = CollectionUtil.isNotEmpty(reqVO.getTopicList());
        if (StringUtils.hasText(sortField) && ALLOWED_SORT_FIELDS.contains(sortField)) {
            // 驼峰转下划线
            String column = camelToUnderscore(sortField);
            if (hasTopicFilter) {
                column = "COALESCE(" + column + ", " + column + ")";
            }
            if ("asc".equalsIgnoreCase(sortOrder)) {
                queryWrapper.orderByAsc(column);
            } else {
                queryWrapper.orderByDesc(column);
            }
        } else {
            // 默认按ID降序
            queryWrapper.orderByDesc(hasTopicFilter ? "COALESCE(id, id)" : "id");
        }
        return selectPage(reqVO, queryWrapper);
    }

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
