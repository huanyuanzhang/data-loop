package com.deepway.adc.data.management.dal.mysql.trigger;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.deepway.adc.data.management.controller.admin.trigger.vo.TriggerDataPageReqVO;
import com.deepway.adc.data.management.dal.dataobject.trigger.TriggerDataDO;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.mybatis.core.mapper.BaseMapperX;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/**
 * 触发数据文件 Mapper
 */
@Mapper
public interface TriggerDataMapper extends BaseMapperX<TriggerDataDO> {

    // 允许排序的字段白名单（驼峰命名），防止SQL注入
    Set<String> ALLOWED_SORT_FIELDS = new HashSet<>(Arrays.asList(
            "id", "triggerDataNo", "eventId", "triggerId", "triggerName", "taskId", "vehicleId", "vin",
            "fileName", "fileType", "dataType", "fileSize", "triggerTime",
            "pingCodeId", "pingCodeNo", "createTime", "updateTime"
    ));

    DateTimeFormatter DATE_TIME_FORMATTER = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

    /**
     * 根据事件ID和文件类型查询记录，忽略逻辑删除过滤（可以查到deleted=1的记录）
     */
    @Select("SELECT * FROM dm_trigger_data WHERE event_id = #{eventId} AND data_type = #{dataType} LIMIT 1")
    TriggerDataDO selectByEventIdAndDataTypeIgnoreDelete(@Param("eventId") String eventId, @Param("dataType") String dataType);

    /**
     * 根据ID更新记录，忽略逻辑删除过滤（可以更新deleted=1的记录）
     */
    @Update("UPDATE dm_trigger_data SET oss_path = #{ossPath}, file_name = #{fileName}, file_size = #{fileSize}, deleted = 0, updater = #{updater}, update_time = NOW() WHERE id = #{id}")
    int updateByIdIgnoreDelete(TriggerDataDO data);

    /**
     * 分页查询触发数据
     */
    default PageResult<TriggerDataDO> selectPage(TriggerDataPageReqVO reqVO) {
        QueryWrapper<TriggerDataDO> queryWrapper = new QueryWrapper<>();
        // 构建查询条件
        queryWrapper.like(StringUtils.hasText(reqVO.getTriggerDataNo()), "trigger_data_no", reqVO.getTriggerDataNo())
                .like(StringUtils.hasText(reqVO.getEventId()), "event_id", reqVO.getEventId())
                .like(StringUtils.hasText(reqVO.getTriggerId()), "trigger_id", reqVO.getTriggerId())
                .like(StringUtils.hasText(reqVO.getTriggerName()), "trigger_name", reqVO.getTriggerName())
                .like(StringUtils.hasText(reqVO.getTaskId()), "task_id", reqVO.getTaskId())
                .like(StringUtils.hasText(reqVO.getVehicleId()), "vehicle_id", reqVO.getVehicleId())
                .like(StringUtils.hasText(reqVO.getVin()), "vin", reqVO.getVin())
                .like(StringUtils.hasText(reqVO.getFileName()), "file_name", reqVO.getFileName())
                .eq(StringUtils.hasText(reqVO.getFileType()), "file_type", reqVO.getFileType())
                .eq(StringUtils.hasText(reqVO.getDataType()), "data_type", reqVO.getDataType())
                .eq(StringUtils.hasText(reqVO.getPingCodeId()), "ping_code_id", reqVO.getPingCodeId())
                .like(StringUtils.hasText(reqVO.getPingCodeNo()), "ping_code_no", reqVO.getPingCodeNo());

        // 触发时间范围查询
        if (StringUtils.hasText(reqVO.getTriggerTimeStart())) {
            LocalDateTime start = LocalDateTime.parse(reqVO.getTriggerTimeStart(), DATE_TIME_FORMATTER);
            queryWrapper.ge("trigger_time", start);
        }
        if (StringUtils.hasText(reqVO.getTriggerTimeEnd())) {
            LocalDateTime end = LocalDateTime.parse(reqVO.getTriggerTimeEnd(), DATE_TIME_FORMATTER);
            queryWrapper.le("trigger_time", end);
        }

        // 动态排序
        String sortField = reqVO.getSortField();
        String sortOrder = reqVO.getSortOrder();
        if (StringUtils.hasText(sortField) && ALLOWED_SORT_FIELDS.contains(sortField)) {
            // 驼峰转下划线
            String column = camelToUnderscore(sortField);
            if ("asc".equalsIgnoreCase(sortOrder)) {
                queryWrapper.orderByAsc(column);
            } else {
                queryWrapper.orderByDesc(column);
            }
        } else {
            // 默认按ID降序
            queryWrapper.orderByDesc("id");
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
