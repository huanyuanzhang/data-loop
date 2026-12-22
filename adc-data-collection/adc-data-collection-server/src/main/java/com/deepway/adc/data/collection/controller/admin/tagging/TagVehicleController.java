package com.deepway.adc.data.collection.controller.admin.tagging;

import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagVehicleRespVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagVehicleSaveReqVO;
import com.deepway.adc.data.collection.service.tagging.TagVehicleService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.annotation.Resource;
import jakarta.validation.Valid;
import lombok.extern.slf4j.Slf4j;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

/**
 * 管理后台 - 车辆候选。运营创建计划时的可选车辆池。
 */
@Tag(name = "管理后台 - 车辆候选")
@RestController
@RequestMapping("/collection/tagging/vehicle")
@Validated
@Slf4j
public class TagVehicleController {

    @Resource
    private TagVehicleService tagVehicleService;

    @PostMapping("/create")
    @Operation(summary = "新增车辆候选")
    public CommonResult<Long> createVehicle(@Valid @RequestBody TagVehicleSaveReqVO reqVO) {
        return success(tagVehicleService.createVehicle(reqVO));
    }

    @GetMapping("/candidates")
    @Operation(summary = "查询全部车辆候选")
    public CommonResult<List<TagVehicleRespVO>> getVehicleCandidates() {
        return success(tagVehicleService.getVehicleCandidates());
    }
}
