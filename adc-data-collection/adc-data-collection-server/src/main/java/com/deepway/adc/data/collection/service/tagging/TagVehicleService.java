package com.deepway.adc.data.collection.service.tagging;

import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagVehicleRespVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagVehicleSaveReqVO;

import java.util.List;

/**
 * 车辆候选 Service（管理端）。车辆池是运营创建计划时的可选来源，不是权威主数据。
 */
public interface TagVehicleService {

    /** 新增车辆候选，车编号已存在则忽略，返回车辆ID。 */
    Long createVehicle(TagVehicleSaveReqVO reqVO);

    /** 查询全部车辆候选，供计划创建时下拉选择。 */
    List<TagVehicleRespVO> getVehicleCandidates();
}
