package com.deepway.adc.data.management.controller.admin.rawdata;

import com.deepway.adc.data.management.controller.admin.rawdata.vo.RawDataPageReqVO;
import com.deepway.adc.data.management.controller.admin.rawdata.vo.RawDataRespVO;
import com.deepway.adc.data.management.controller.admin.rawdata.vo.RawRetryClipReqVO;
import com.deepway.adc.data.management.controller.admin.vo.ClipRetryResultRespVO;
import com.deepway.adc.data.management.service.rawdata.RawDataService;
import com.deepway.adc.data.management.service.rawdata.RawDataPairingService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.common.pojo.PageResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.context.annotation.Lazy;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import javax.annotation.Resource;
import javax.validation.Valid;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

@Tag(name = "管理后台 - 原始数据")
@RestController
@RequestMapping("/data/raw")
@Validated
public class RawDataController {

    @Resource
    private RawDataService rawDataService;

    @Lazy
    @Resource
    private RawDataPairingService rawDataPairingService;

    @GetMapping("/page")
    @Operation(summary = "分页查询原始数据")
    public CommonResult<PageResult<RawDataRespVO>> getRawDataPage(@Valid RawDataPageReqVO reqVO) {
        return success(rawDataService.getRawDataPage(reqVO));
    }

    @PostMapping("/retry-clip")
    @Operation(summary = "人工重试切clip：仅clip_failed状态的master允许，单次最多100条")
    public CommonResult<ClipRetryResultRespVO> retryClipPipeline(@Valid @RequestBody RawRetryClipReqVO reqVO) {
        return success(rawDataPairingService.retryClipPipeline(reqVO.getRawDataNos()));
    }

}
