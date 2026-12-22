package com.deepway.adc.data.collection.service.tagging;

import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagVehicleRespVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagVehicleSaveReqVO;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagVehicleDO;
import com.deepway.adc.data.collection.repository.tagging.TagVehicleRepository;
import com.deepway.adc.framework.common.util.object.BeanUtils;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.validation.annotation.Validated;

import java.util.List;

/**
 * 车辆候选 Service 实现。
 */
@Service
@Validated
@Slf4j
public class TagVehicleServiceImpl implements TagVehicleService {

    @Resource
    private TagVehicleRepository tagVehicleRepository;

    @Override
    public Long createVehicle(TagVehicleSaveReqVO reqVO) {
        String vehicleNo = reqVO.getVehicleNo().trim();
        TagVehicleDO existing = tagVehicleRepository.selectByVehicleNo(vehicleNo);
        if (existing != null) {
            // 车编号全表唯一，重复新增视为幂等，直接返回已有ID。
            log.info("[createVehicle] 车辆候选已存在，幂等返回，id={}, vehicleNo={}", existing.getId(), vehicleNo);
            return existing.getId();
        }
        TagVehicleDO vehicle = BeanUtils.toBean(reqVO, TagVehicleDO.class);
        vehicle.setId(null);
        vehicle.setVehicleNo(vehicleNo);
        tagVehicleRepository.insert(vehicle);
        log.info("[createVehicle] 车辆候选已新增，id={}, vehicleNo={}", vehicle.getId(), vehicleNo);
        return vehicle.getId();
    }

    @Override
    public List<TagVehicleRespVO> getVehicleCandidates() {
        List<TagVehicleDO> list = tagVehicleRepository.selectAllCandidates();
        return BeanUtils.toBean(list, TagVehicleRespVO.class);
    }
}
