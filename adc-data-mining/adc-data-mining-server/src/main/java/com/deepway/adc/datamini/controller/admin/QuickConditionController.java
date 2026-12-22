package com.deepway.adc.datamini.controller.admin;

import com.deepway.adc.datamini.controller.vo.quickcondition.QuickConditionRespVO;
import com.deepway.adc.datamini.controller.vo.quickcondition.QuickConditionSaveReqVO;
import com.deepway.adc.datamini.service.QuickConditionService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.annotation.Resource;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * 快捷条件控制器（mining_quick_condition 落库；业务失败由 Service 抛 ServiceException，
 * 框架 GlobalExceptionHandler 统一转 HTTP 200 + CommonResult.error）
 */
@Tag(name = "快捷条件")
@RestController
@RequestMapping("/quick/conditions")
public class QuickConditionController {

    @Resource
    private QuickConditionService quickConditionService;

    @Operation(summary = "获取快捷查询条件列表（自己的 + 共享的，按更新时间倒序）")
    @GetMapping("/getList")
    public CommonResult<List<QuickConditionRespVO>> listQuickConditions() {
        return CommonResult.success(quickConditionService.listQuickConditions());
    }

    @Operation(summary = "新增快捷查询条件")
    @PostMapping("/save")
    public CommonResult<Long> createQuickCondition(@Valid @RequestBody QuickConditionSaveReqVO reqVO) {
        return CommonResult.success(quickConditionService.createQuickCondition(reqVO));
    }

    @Operation(summary = "删除快捷查询条件（软删除，仅创建者可删）")
    @DeleteMapping("/delete/{id}")
    public CommonResult<Boolean> deleteQuickCondition(@Parameter(description = "快捷条件 ID") @PathVariable Long id) {
        quickConditionService.deleteQuickCondition(id);
        return CommonResult.success(true);
    }
}