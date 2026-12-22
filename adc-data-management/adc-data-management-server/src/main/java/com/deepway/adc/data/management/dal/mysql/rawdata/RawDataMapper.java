package com.deepway.adc.data.management.dal.mysql.rawdata;

import cn.hutool.core.collection.CollUtil;
import cn.hutool.core.util.StrUtil;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.deepway.adc.data.management.controller.admin.rawdata.vo.RawDataPageReqVO;
import com.deepway.adc.data.management.dal.dataobject.rawdata.RawDataDO;
import com.deepway.adc.data.management.enums.rawdata.DeviceTypeEnum;
import com.deepway.adc.data.management.enums.rawdata.RawDataStatusEnum;
import com.deepway.adc.data.management.enums.slice.SliceDataTypeEnum;
import com.deepway.adc.data.management.util.StoragePathUtil;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.mybatis.core.mapper.BaseMapperX;
import org.apache.ibatis.annotations.Mapper;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Set;

/**
 * 原始数据 Mapper
 */
@Mapper
public interface RawDataMapper extends BaseMapperX<RawDataDO> {

    default RawDataDO selectByStoragePath(String storagePath) {
        // storage_path 入库被 StoragePathInterceptor 规范化，比对前需按同一口径转换
        return selectOne(RawDataDO::getStoragePath, StoragePathUtil.normalize(storagePath));
    }

    default RawDataDO selectByRawDataNo(String rawDataNo) {
        return selectOne(RawDataDO::getRawDataNo, rawDataNo);
    }

    default RawDataDO selectByRecordingNameAndDevice(String recordingName, String device) {
        return selectOne(new QueryWrapper<RawDataDO>()
                .eq("recording_name", recordingName)
                .eq("device", device)
                .last("LIMIT 1"));
    }

    /**
     * 键集分页扫描未完成配对的 master 记录（pair_complete 不为 true，data_type='bag'，创建时间在15天内）。
     * 超过15天的记录视为无效，直接丢弃不再回填 Redis。
     *
     * @param lastId        上一批最大 id，首批传 0
     * @param limit         每批数量
     * @param minCreateTime 最小创建时间（15天前），早于此时间的记录不再扫描
     */
    default List<RawDataDO> selectUnpairedMasters(long lastId, int limit, LocalDateTime minCreateTime) {
        LambdaQueryWrapper<RawDataDO> qw = new LambdaQueryWrapper<>();
        qw.select(RawDataDO::getId,
                        RawDataDO::getVehicleId,
                        RawDataDO::getCollectDate,
                        RawDataDO::getStartTime,
                        RawDataDO::getEndTime,
                        RawDataDO::getStoragePath,
                        RawDataDO::getDevice)
                .eq(RawDataDO::getDevice, DeviceTypeEnum.MASTER.getDevice())
                .eq(RawDataDO::getDataType, SliceDataTypeEnum.BAG.getDataType())
                .ge(RawDataDO::getCreateTime, minCreateTime)
                .and(w -> w.isNull(RawDataDO::getPairComplete)
                        .or().eq(RawDataDO::getPairComplete, false))
                .gt(RawDataDO::getId, lastId)
                .orderByAsc(RawDataDO::getId)
                .last("LIMIT " + limit);
        return selectList(qw);
    }

    /**
     * 查询同一车辆、同一采集日下所有 data_type='bag' 的 slave 记录（仅取时间范围、id、存储路径）。
     */
    default List<RawDataDO> selectSlavesForMatching(String vehicleId, String collectDate) {
        LambdaQueryWrapper<RawDataDO> qw = new LambdaQueryWrapper<>();
        qw.select(RawDataDO::getId,
                        RawDataDO::getStartTime,
                        RawDataDO::getEndTime,
                        RawDataDO::getStoragePath)
                .eq(RawDataDO::getDevice, DeviceTypeEnum.SLAVE.getDevice())
                .eq(RawDataDO::getDataType, SliceDataTypeEnum.BAG.getDataType())
                .eq(RawDataDO::getVehicleId, vehicleId)
                .eq(RawDataDO::getCollectDate, collectDate);
        return selectList(qw);
    }

    /**
     * 查询 master 的 pair_complete 状态及触发clip所需字段，用于判断是否已触发过并获取完整属性。
     */
    default RawDataDO selectMasterForClip(Long id) {
        LambdaQueryWrapper<RawDataDO> qw = new LambdaQueryWrapper<>();
        qw.select(RawDataDO::getId,
                        RawDataDO::getPairComplete,
                        RawDataDO::getStatus,
                        RawDataDO::getRawDataNo,
                        RawDataDO::getDataType,
                        RawDataDO::getVehicleId,
                        RawDataDO::getCollectDate,
                        RawDataDO::getStoragePath,
                        RawDataDO::getCreateTime)
                .eq(RawDataDO::getId, id);
        return selectOne(qw);
    }

    default int updateStatusById(Long id, String status) {
        LambdaUpdateWrapper<RawDataDO> uw = new LambdaUpdateWrapper<>();
        uw.eq(RawDataDO::getId, id)
                .set(RawDataDO::getStatus, status);
        return update(null, uw);
    }

    /**
     * 条件更新状态（CAS），用于人工重试切clip前占位，防止并发重复触发流水线
     */
    default int casUpdateStatusById(Long id, String fromStatus, String toStatus) {
        LambdaUpdateWrapper<RawDataDO> uw = new LambdaUpdateWrapper<>();
        uw.eq(RawDataDO::getId, id)
                .eq(RawDataDO::getStatus, fromStatus)
                .set(RawDataDO::getStatus, toStatus);
        return update(null, uw);
    }

    /**
     * 按 rawDataNo 回写切clip状态与失败原因。clip_completed 为终态：
     * 条件更新保证已是 clip_completed 的记录不会被迟到的失败/取消回调改成其他状态（原子条件，无 check-then-act 竞态）。
     * errorMessage：失败时存流水线 errorMessage，成功时传 null 置空。
     */
    default int updateStatusByRawDataNo(String rawDataNo, String status, String errorMessage) {
        LambdaUpdateWrapper<RawDataDO> uw = new LambdaUpdateWrapper<>();
        uw.eq(RawDataDO::getRawDataNo, rawDataNo)
                .set(RawDataDO::getStatus, status)
                .set(RawDataDO::getErrorMessage, errorMessage);
        if (!RawDataStatusEnum.CLIP_COMPLETED.getStatus().equals(status)) {
            uw.ne(RawDataDO::getStatus, RawDataStatusEnum.CLIP_COMPLETED.getStatus());
        }
        return update(null, uw);
    }

    /**
     * 配对完成后一次性更新：配对结果 + clip 触发状态。
     * 仅当 pair_complete 不为 true 时更新，防止覆盖已完成配对。
     *
     * @return 影响行数
     */
    default int updatePairResultAndClipStatus(Long masterId, String pairedIds, boolean pairComplete, String clipStatus) {
        LambdaUpdateWrapper<RawDataDO> uw = new LambdaUpdateWrapper<>();
        uw.eq(RawDataDO::getId, masterId)
                .and(w -> w.isNull(RawDataDO::getPairComplete)
                        .or().eq(RawDataDO::getPairComplete, false))
                .set(RawDataDO::getPairedRawDataIds, pairedIds)
                .set(RawDataDO::getPairComplete, pairComplete)
                .set(RawDataDO::getStatus, clipStatus);
        return update(null, uw);
    }

    /**
     * 更新 master 的配对结果（配对 slave ID 列表 + 是否完成）。
     * 仅当 pair_complete 不为 true 时更新，防止覆盖已完成配对。
     *
     * @return 影响行数
     */
    default int updatePairResult(Long masterId, String pairedIds, boolean pairComplete) {
        LambdaUpdateWrapper<RawDataDO> uw = new LambdaUpdateWrapper<>();
        uw.eq(RawDataDO::getId, masterId)
                .and(w -> w.isNull(RawDataDO::getPairComplete)
                        .or().eq(RawDataDO::getPairComplete, false))
                .set(RawDataDO::getPairedRawDataIds, pairedIds)
                .set(RawDataDO::getPairComplete, pairComplete);
        return update(null, uw);
    }

    /**
     * 键集分页查询需要触发 clip 切分的 ebag master 记录：
     * device='master'、data_type='ebag'、status='uploaded'（未触发切分）、
     * 更新时间早于指定时间、创建时间在指定范围内，排除 L2 租户（L2 不切 clip）。
     * 使用 update_time 判断：ebag 记录入库后文件上传完成会更新记录，update_time 距现在超过延迟时间说明上传已稳定。
     *
     * @param lastId        上一批最大 id，首批传 0
     * @param maxUpdateTime 最大更新时间（即延迟时间之前），仅查询早于此时间的记录
     * @param minCreateTime 最小创建时间，早于此时间的记录不再触发
     * @param l2TenantId    L2 租户 ID，非空时排除（L2 不切 clip）
     * @param limit         每批数量
     */
    default List<RawDataDO> selectEbagMastersForClip(long lastId, LocalDateTime maxUpdateTime,
                                                     LocalDateTime minCreateTime, Long l2TenantId, int limit) {
        LambdaQueryWrapper<RawDataDO> qw = new LambdaQueryWrapper<>();
        qw.select(RawDataDO::getId,
                        RawDataDO::getRawDataNo,
                        RawDataDO::getVehicleId,
                        RawDataDO::getDataType,
                        RawDataDO::getCollectDate,
                        RawDataDO::getStoragePath)
                .eq(RawDataDO::getDevice, DeviceTypeEnum.MASTER.getDevice())
                .eq(RawDataDO::getDataType, SliceDataTypeEnum.EBAG.getDataType())
                .eq(RawDataDO::getStatus, RawDataStatusEnum.UPLOADED.getStatus())
                .ne(l2TenantId != null, RawDataDO::getTenantId, l2TenantId)
                .le(RawDataDO::getUpdateTime, maxUpdateTime)
                .ge(minCreateTime != null, RawDataDO::getCreateTime, minCreateTime)
                .gt(RawDataDO::getId, lastId)
                .orderByAsc(RawDataDO::getId)
                .last("LIMIT " + limit);
        return selectList(qw);
    }

    default PageResult<RawDataDO> selectPage(RawDataPageReqVO reqVO) {
        QueryWrapper<RawDataDO> queryWrapper = new QueryWrapper<>();
        queryWrapper.like(StrUtil.isNotBlank(reqVO.getRawDataNo()), "raw_data_no", reqVO.getRawDataNo())
                .like(StrUtil.isNotBlank(reqVO.getRecordingName()), "recording_name", reqVO.getRecordingName())
                .eq(StrUtil.isNotBlank(reqVO.getDevice()), "device", reqVO.getDevice())
                .eq(StringUtils.hasText(reqVO.getDataType()), "data_type", reqVO.getDataType())
                .like(StringUtils.hasText(reqVO.getVehicleId()), "vehicle_id", reqVO.getVehicleId())
                .eq(reqVO.getCollectRecordId() != null, "collect_record_id", reqVO.getCollectRecordId())
                .ge(StrUtil.isNotBlank(reqVO.getCollectDateStart()), "collect_date", reqVO.getCollectDateStart())
                .le(StrUtil.isNotBlank(reqVO.getCollectDateEnd()), "collect_date", reqVO.getCollectDateEnd())
                .ge(reqVO.getStartTime() != null, "start_time", reqVO.getStartTime())
                .le(reqVO.getEndTime() != null, "end_time", reqVO.getEndTime())
                .eq(StrUtil.isNotBlank(reqVO.getStatus()), "status", reqVO.getStatus())
                .eq(StrUtil.isNotBlank(reqVO.getUploadStatus()), "upload_status", reqVO.getUploadStatus());

        // 动态排序（白名单校验防SQL注入）
        String sortField = reqVO.getSortField();
        String sortOrder = reqVO.getSortOrder();
        if (StrUtil.isNotBlank(sortField) && ALLOWED_SORT_FIELDS.contains(sortField)) {
            String column = camelToUnderscore(sortField);
            if ("asc".equalsIgnoreCase(sortOrder)) {
                queryWrapper.orderByAsc(column);
            } else {
                queryWrapper.orderByDesc(column);
            }
        } else {
            queryWrapper.orderByDesc("id"); // 默认按ID降序
        }
        return selectPage(reqVO, queryWrapper);
    }

    /**
     * 允许排序的字段白名单，防止SQL注入
     */
    Set<String> ALLOWED_SORT_FIELDS = CollUtil.newHashSet(
            "id", "rawDataNo", "recordingName", "device", "collectRecordId", "collectDate",
            "startTime", "endTime", "durationSec", "fileCount", "totalSize",
            "createTime", "updateTime", "status", "uploadStatus"
    );

    /**
     * 驼峰转下划线数据库列名
     */
    private static String camelToUnderscore(String camelCase) {
        if (StrUtil.isBlank(camelCase)) {
            return "id";
        }
        StringBuilder sb = new StringBuilder();
        for (char c : camelCase.toCharArray()) {
            if (Character.isUpperCase(c)) {
                sb.append('_').append(Character.toLowerCase(c));
            } else {
                sb.append(c);
            }
        }
        return sb.toString();
    }

}
