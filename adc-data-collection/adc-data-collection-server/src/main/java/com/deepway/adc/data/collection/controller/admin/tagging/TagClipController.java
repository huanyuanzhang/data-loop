package com.deepway.adc.data.collection.controller.admin.tagging;

import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagClipDetailRespVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagClipPageReqVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagClipRematchReqVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagClipRematchRespVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagClipRespVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagClipStatusCountRespVO;
import com.deepway.adc.data.collection.service.tagging.TagClipService;
import com.deepway.adc.data.collection.service.dto.tagging.TagClipBatchMatchReqDTO;
import com.deepway.adc.data.collection.service.dto.tagging.TagClipBatchMatchRespDTO;
import com.deepway.adc.framework.tenant.core.aop.TenantIgnore;
import jakarta.annotation.security.PermitAll;
import org.springframework.web.bind.annotation.RequestParam;
import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.common.pojo.PageResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.annotation.Resource;
import jakarta.validation.Valid;
import lombok.extern.slf4j.Slf4j;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

/**
 * 管理后台 - CLIP 台账。查询匹配状态、状态计数，并按台账ID手动重匹配。
 */
@Tag(name = "管理后台 - CLIP 台账")
@RestController
@RequestMapping("/collection/tagging/clip")
@Validated
@Slf4j
public class TagClipController {

    @Resource
    private TagClipService tagClipService;

    @GetMapping("/page")
    @Operation(summary = "分页查询 CLIP 台账")
    public CommonResult<PageResult<TagClipRespVO>> getClipPage(@Valid TagClipPageReqVO reqVO) {
        return success(tagClipService.getClipPage(reqVO));
    }

    @GetMapping("/status-count")
    @Operation(summary = "按过滤条件统计四个匹配状态数量")
    public CommonResult<TagClipStatusCountRespVO> getClipStatusCount(@Valid TagClipPageReqVO reqVO) {
        return success(tagClipService.getClipStatusCount(reqVO));
    }

    @GetMapping("/detail/{id}")
    @Operation(summary = "查询 CLIP 台账详情与标签结果")
    public CommonResult<TagClipDetailRespVO> getClipDetail(@PathVariable("id") Long id) {
        return success(tagClipService.getClipDetail(id));
    }

    @PostMapping("/rematch")
    @Operation(summary = "手动重匹配，返回成功、冲突与失败数量")
    public CommonResult<TagClipRematchRespVO> rematch(@Valid @RequestBody TagClipRematchReqVO reqVO) {
        return success(tagClipService.rematch(reqVO.getIds(), reqVO.getReason()));
    }

    @PostMapping("/batch-match")
    @PermitAll
    @TenantIgnore
    @Operation(summary = "提交 CLIP 异步重匹配任务", description = "条件按每批读取时判断，并非提交时快照；已匹配和无命中记录也会重跑。任务进度保留七天，不自动断点续跑。")
    public CommonResult<TagClipBatchMatchRespDTO> submitBatchMatch(@Valid @RequestBody TagClipBatchMatchReqDTO reqDTO) {
        return success(tagClipService.submitBatchMatch(reqDTO));
    }

    @GetMapping("/batch-match-task")
    @PermitAll
    @TenantIgnore
    @Operation(summary = "查询 CLIP 批量匹配进度")
    public CommonResult<TagClipBatchMatchRespDTO> getBatchMatchTask(@RequestParam("taskId") String taskId) {
        return success(tagClipService.getBatchMatchTask(taskId));
    }
}
