package com.deepway.adc.data.collection.controller.admin;

import com.deepway.adc.data.collection.enums.ApiConstants;
import com.deepway.adc.framework.common.pojo.CommonResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

@Tag(name = "管理后台 - 数据采集")
@RestController
@RequestMapping(ApiConstants.PREFIX)
public class DataCollectionController {

    @GetMapping("/health")
    @Operation(summary = "健康检查")
    public CommonResult<Map<String, String>> health() {
        return success(Map.of(
                "application", ApiConstants.NAME,
                "status", "UP"
        ));
    }

}
