package com.deepway.adc.data.collection.controller.admin.tagging;

import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagRecordBatchActReqVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagRecordPageReqVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagRecordRespVO;
import com.deepway.adc.data.collection.service.tagging.TagRecordService;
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
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

/**
 * 管理后台 - 打标记录（P4）。富筛选查询与批量确认 / 撤回 / 作废。
 */
@Tag(name = "管理后台 - 打标记录")
@RestController
@RequestMapping("/collection/tagging/record")
@Validated
@Slf4j
public class TagRecordController {

    @Resource
    private TagRecordService tagRecordService;

    @GetMapping("/page")
    @Operation(summary = "分页查询打标记录")
    public CommonResult<PageResult<TagRecordRespVO>> getRecordPage(@Valid TagRecordPageReqVO reqVO) {
        return success(tagRecordService.getRecordPage(reqVO));
    }

    @PostMapping("/batch-act")
    @Operation(summary = "批量确认/撤回/作废记录，返回实际改动行数")
    public CommonResult<Integer> batchAct(@Valid @RequestBody TagRecordBatchActReqVO reqVO) {
        return success(tagRecordService.batchAct(reqVO));
    }
}
