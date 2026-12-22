package com.deepway.adc.datamini.controller.admin.tag;

import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.datamini.controller.vo.tag.TagVersionDetailRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagVersionPageReqVO;
import com.deepway.adc.datamini.controller.vo.tag.TagVersionRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagVersionReviewReqVO;
import com.deepway.adc.datamini.controller.vo.tag.TagVersionRollbackReqVO;
import com.deepway.adc.datamini.service.TagVersionService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.annotation.Resource;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

/**
 * 管理后台标签树版本和审核接口。
 */
@Tag(name = "管理后台 - 标签树版本")
@RestController
@RequestMapping("/tag-version")
@Validated
public class TagVersionController {

    @Resource
    private TagVersionService tagVersionService;

    @PostMapping("/submit-review")
    @Operation(summary = "提交版本审核")
    @PreAuthorize("@ss.hasPermission('mining:tag-version:submit')")
    public CommonResult<Boolean> submitTagVersionReview(@RequestParam("versionCode") @NotBlank String tagTreeVersionCode) {
        tagVersionService.submitReview(tagTreeVersionCode);
        return success(true);
    }

    @PostMapping("/review")
    @Operation(summary = "审核版本发布")
    @PreAuthorize("@ss.hasPermission('mining:tag-version:review')")
    public CommonResult<Boolean> reviewTagVersion(@Valid @RequestBody TagVersionReviewReqVO tagVersionReviewReqVO) {
        tagVersionService.reviewVersion(tagVersionReviewReqVO);
        return success(true);
    }

    @PutMapping("/abandon")
    @Operation(summary = "废弃草稿")
    @PreAuthorize("@ss.hasPermission('mining:tag-version:delete')")
    public CommonResult<Boolean> abandonTagVersion(@RequestParam("versionCode") @NotBlank String tagTreeVersionCode) {
        tagVersionService.abandonVersion(tagTreeVersionCode);
        return success(true);
    }

    @PostMapping("/rollback")
    @Operation(summary = "基于驳回或废弃版本创建回滚草稿")
    @PreAuthorize("@ss.hasPermission('mining:tag-version:rollback')")
    public CommonResult<TagVersionRespVO> rollbackTagVersion(@Valid @RequestBody TagVersionRollbackReqVO tagVersionRollbackReqVO) {
        return success(tagVersionService.rollback(tagVersionRollbackReqVO));
    }

    @GetMapping("/detail")
    @Operation(summary = "查询版本详情和发布差异")
    @PreAuthorize("@ss.hasPermission('mining:tag-version:detail')")
    public CommonResult<TagVersionDetailRespVO> getTagVersionDetail(@RequestParam("versionCode") @NotBlank String tagTreeVersionCode) {
        return success(tagVersionService.getVersionDetail(tagTreeVersionCode));
    }

    @PostMapping("/page")
    @Operation(summary = "分页查询版本列表")
    @PreAuthorize("@ss.hasPermission('mining:tag-version:query')")
    public CommonResult<PageResult<TagVersionRespVO>> getTagVersionPage(@Valid @RequestBody TagVersionPageReqVO tagVersionPageReqVO) {
        return success(tagVersionService.getVersionPage(tagVersionPageReqVO));
    }
}
