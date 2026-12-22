package com.deepway.adc.data.management.controller.admin.slice;

import com.deepway.adc.data.management.controller.admin.slice.vo.SliceDataPageReqVO;
import com.deepway.adc.data.management.controller.admin.slice.vo.SliceDataRespVO;
import com.deepway.adc.data.management.controller.admin.slice.vo.SliceRetryClipReqVO;
import com.deepway.adc.data.management.controller.admin.vo.ClipRetryResultRespVO;
import com.deepway.adc.data.management.framework.datalake.config.DataLakeProperties;
import com.deepway.adc.data.management.job.RawDataClipJob;
import com.deepway.adc.data.management.service.slice.SliceDataService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.tenant.core.aop.TenantIgnore;
import com.deepway.adc.framework.tenant.core.context.TenantContextHolder;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.annotation.security.PermitAll;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDateTime;
import java.util.List;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

/**
 * 管理后台 - 切片数据
 */
@Tag(name = "管理后台 - 切片数据")
@RestController
@RequestMapping("/data/slice")
@Validated
@RequiredArgsConstructor
public class SliceDataController {

    private final SliceDataService sliceDataService;
    private final DataLakeProperties dataLakeProperties;

    @GetMapping("/page")
    @Operation(summary = "分页查询切片数据")
    public CommonResult<PageResult<SliceDataRespVO>> getSliceDataPage(@Valid SliceDataPageReqVO reqVO) {
        return success(sliceDataService.getSliceDataPage(reqVO));
    }

    @PostMapping("/page")
    @Operation(summary = "分页查询切片数据（POST，避免 GET URL 超长）")
    public CommonResult<PageResult<SliceDataRespVO>> getSliceDataPageByPost(@RequestBody @Valid SliceDataPageReqVO reqVO) {
        return success(sliceDataService.getSliceDataPage(reqVO));
    }

    @GetMapping("/list")
    @Operation(summary = "批量查询切片数据")
    @PermitAll
    @TenantIgnore
    public CommonResult<List<SliceDataRespVO>> getSliceData(@Valid SliceDataPageReqVO reqVO) {
        // 如果没有指定租户，设置默认租户
        try {
            if (TenantContextHolder.getTenantId() == null) {
                TenantContextHolder.setTenantId(dataLakeProperties.getDefaultTenantId());
            }
            return sliceDataService.getSliceData(reqVO);
        } finally {
            TenantContextHolder.clear();
        }
    }


    @GetMapping("/test")
    @Operation(summary = "测试批量更新PingCode可视化链接")
    @PermitAll
    @TenantIgnore
    public CommonResult<String> test(@RequestParam(required = false) String sourceId) {
        return success("处理完成");
    }

    @PostMapping("/trigger-clip-pipeline-for-alg")
    @Operation(summary = "临时接口：批量触发指定创建时间区间内的alg模块切片的clip切分流水线")
    @PermitAll
    @TenantIgnore
    public CommonResult<Integer> triggerClipPipelineForAlg(@RequestParam String createTimeAfter,
                                                            @RequestParam String createTimeBefore) {
        LocalDateTime after = LocalDateTime.parse(createTimeAfter);
        LocalDateTime before = LocalDateTime.parse(createTimeBefore);
        int count = sliceDataService.triggerClipPipelineForAlgSince(after, before);
        return success(count);
    }

    @PostMapping("/retry-clip")
    @Operation(summary = "人工重试切clip：仅clip_failed状态允许，单次最多100条")
    public CommonResult<ClipRetryResultRespVO> retryClipPipeline(@Valid @RequestBody SliceRetryClipReqVO reqVO) {
        return success(sliceDataService.retryClipPipeline(reqVO.getSliceDataNos()));
    }


}