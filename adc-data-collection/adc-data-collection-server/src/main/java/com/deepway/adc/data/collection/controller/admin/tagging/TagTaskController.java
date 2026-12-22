package com.deepway.adc.data.collection.controller.admin.tagging;

import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagTaskPageReqVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagTaskRespVO;
import com.deepway.adc.data.collection.service.tagging.TagTaskService;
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
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

/**
 * 管理后台 - 打标作业（P2）。作业由打标台按需创建，管理端查看与作废。
 */
@Tag(name = "管理后台 - 打标作业")
@RestController
@RequestMapping("/collection/tagging/task")
@Validated
@Slf4j
public class TagTaskController {

    @Resource
    private TagTaskService tagTaskService;

    @GetMapping("/page")
    @Operation(summary = "分页查询打标作业")
    public CommonResult<PageResult<TagTaskRespVO>> getTaskPage(@Valid TagTaskPageReqVO reqVO) {
        return success(tagTaskService.getTaskPage(reqVO));
    }

    @PutMapping("/invalidate/{id}")
    @Operation(summary = "作废打标作业")
    public CommonResult<Boolean> invalidateTask(@PathVariable("id") Long id) {
        tagTaskService.invalidateTask(id);
        return success(true);
    }
}
