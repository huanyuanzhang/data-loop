package com.deepway.adc.datamini.controller.admin.tag;

import com.deepway.adc.datamini.controller.vo.tag.TagModifyConfirmBatchReqVO;
import com.deepway.adc.datamini.controller.vo.tag.TagModifyConfirmBatchRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagModifyPageReqVO;
import com.deepway.adc.datamini.controller.vo.tag.TagModifyRecordRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagModifySubmitReqVO;
import com.deepway.adc.datamini.service.TagModifyRecordService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.common.pojo.PageResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.annotation.Resource;
import jakarta.validation.Valid;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

/**
 * 管理后台标签修改记录接口（提交-确认两段式）。
 *
 * <p>权限点（{@code mining:tag-modify:create} / {@code mining:tag-modify:query} /
 * {@code mining:tag-modify:confirm}）按用户决策本期暂不挂接，后续补上 @PreAuthorize 注解即可。</p>
 */
@Tag(name = "管理后台 - 标签修改记录")
@RestController
@RequestMapping("/tag-modify")
@Validated
public class TagModifyRecordController {

    @Resource
    private TagModifyRecordService tagModifyRecordService;

    @PostMapping("/submit")
    @Operation(summary = "批量提交标签修改（单事务，任一失败整批回滚）")
    // TODO 后续补权限：@PreAuthorize("@ss.hasPermission('mining:tag-modify:create')")
    public CommonResult<List<TagModifyRecordRespVO>> submitTagModifyBatch(
            @Valid @RequestBody TagModifySubmitReqVO tagModifySubmitReqVO) {
        return success(tagModifyRecordService.submitBatch(tagModifySubmitReqVO));
    }

    @GetMapping("/page")
    @Operation(summary = "分页查询标签修改记录（待确认列表与修改历史共用）")
    // TODO 后续补权限：@PreAuthorize("@ss.hasPermission('mining:tag-modify:query')")
    public CommonResult<PageResult<TagModifyRecordRespVO>> getTagModifyRecordPage(
            @Valid TagModifyPageReqVO tagModifyPageReqVO) {
        return success(tagModifyRecordService.getModifyRecordPage(tagModifyPageReqVO));
    }

    @PostMapping("/confirm")
    @Operation(summary = "确认单条标签修改记录（写回结果表，记录置已生效）")
    // TODO 后续补权限：@PreAuthorize("@ss.hasPermission('mining:tag-modify:confirm')")
    public CommonResult<TagModifyRecordRespVO> confirmTagModifyRecord(@RequestParam("id") Long id) {
        return success(tagModifyRecordService.confirmRecord(id));
    }

    @PostMapping("/confirm/batch")
    @Operation(summary = "批量确认标签修改记录（逐条独立事务，返回成功/失败明细）")
    // TODO 后续补权限：@PreAuthorize("@ss.hasPermission('mining:tag-modify:confirm')")
    public CommonResult<TagModifyConfirmBatchRespVO> confirmTagModifyBatch(
            @Valid @RequestBody TagModifyConfirmBatchReqVO tagModifyConfirmBatchReqVO) {
        return success(tagModifyRecordService.confirmBatch(tagModifyConfirmBatchReqVO.getIds()));
    }
}
