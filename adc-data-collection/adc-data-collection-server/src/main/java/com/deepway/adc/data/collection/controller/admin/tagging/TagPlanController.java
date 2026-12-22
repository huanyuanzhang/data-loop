package com.deepway.adc.data.collection.controller.admin.tagging;

import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagPlanDetailRespVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagPlanPageReqVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagPlanRespVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagPlanSaveReqVO;
import com.deepway.adc.data.collection.service.tagging.TagPlanService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.common.pojo.PageResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.annotation.Resource;
import jakarta.validation.Valid;
import lombok.extern.slf4j.Slf4j;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

/**
 * 管理后台 - 打标计划（P1）。运营圈选标签值、车辆白名单、日期范围生成共享打标计划。
 */
@Tag(name = "管理后台 - 打标计划")
@RestController
@RequestMapping("/collection/tagging/plan")
@Validated
@Slf4j
public class TagPlanController {

    @Resource
    private TagPlanService tagPlanService;

    @PostMapping("/create")
    @Operation(summary = "创建打标计划")
    public CommonResult<Long> createPlan(@Valid @RequestBody TagPlanSaveReqVO reqVO) {
        return success(tagPlanService.createPlan(reqVO));
    }

    @PutMapping("/update")
    @Operation(summary = "修改打标计划（含重新圈选明细）")
    public CommonResult<Boolean> updatePlan(@Valid @RequestBody TagPlanSaveReqVO reqVO) {
        tagPlanService.updatePlan(reqVO);
        return success(true);
    }

    @PutMapping("/close/{id}")
    @Operation(summary = "关闭打标计划")
    public CommonResult<Boolean> closePlan(@PathVariable("id") Long id) {
        tagPlanService.closePlan(id);
        return success(true);
    }

    @PutMapping("/reset-link/{id}")
    @Operation(summary = "重置共享链接，返回新计划号")
    public CommonResult<String> resetPlanLink(@PathVariable("id") Long id) {
        return success(tagPlanService.resetPlanLink(id));
    }

    @GetMapping("/page")
    @Operation(summary = "分页查询打标计划")
    public CommonResult<PageResult<TagPlanRespVO>> getPlanPage(@Valid TagPlanPageReqVO reqVO) {
        return success(tagPlanService.getPlanPage(reqVO));
    }

    @GetMapping("/detail/{id}")
    @Operation(summary = "查询打标计划详情（含明细）")
    public CommonResult<TagPlanDetailRespVO> getPlanDetail(@PathVariable("id") Long id) {
        return success(tagPlanService.getPlanDetail(id));
    }
}
