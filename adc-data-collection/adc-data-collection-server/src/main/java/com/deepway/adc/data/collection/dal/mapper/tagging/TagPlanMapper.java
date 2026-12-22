package com.deepway.adc.data.collection.dal.mapper.tagging;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagPlanDO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.time.LocalDate;
import java.util.List;

/**
 * 打标计划 Mapper。
 */
@Mapper
public interface TagPlanMapper extends BaseMapper<TagPlanDO> {

    /**
     * 原子增减明细项冗余计数 item_count，避免读改写竞态。SQL 见 mapper/tagging/TagPlanMapper.xml。
     *
     * @param planId 计划ID
     * @param delta  增量，可为负
     * @return 受影响行数
     */
    int updateItemCount(@Param("planId") Long planId, @Param("delta") int delta);

    /**
     * 批量关闭到期计划（date_to 早于 today 且仍进行中）。SQL 见 mapper/tagging/TagPlanMapper.xml。
     *
     * @param today 当天日期（Asia/Shanghai）
     * @return 受影响行数
     */
    int closeExpiredPlans(@Param("today") LocalDate today);

    /**
     * 按车辆 + 业务日期查询进行中的打标计划。SQL 见 mapper/tagging/TagPlanMapper.xml。
     *
     * <p>条件：deleted=0、plan_status=2(进行中)、bizDate 在 [date_from, date_to] 区间内、
     * vehicle_scope（JSONB 数组）包含 vehicleNo。结果按 id 升序。</p>
     *
     * @param vehicleNo 车辆编号
     * @param bizDate   业务日期（Asia/Shanghai）
     * @return 进行中的计划列表，按 id 升序
     */
    List<TagPlanDO> selectListByVehicleAndDate(@Param("vehicleNo") String vehicleNo,
                                               @Param("bizDate") LocalDate bizDate);
}
