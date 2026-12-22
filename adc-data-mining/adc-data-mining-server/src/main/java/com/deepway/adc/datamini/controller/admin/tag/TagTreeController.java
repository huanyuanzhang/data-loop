package com.deepway.adc.datamini.controller.admin.tag;

import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeCurrentChangeRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeNodeListRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeNodeQueryReqVO;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeTagPageReqVO;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeTagRespVO;
import com.deepway.adc.datamini.service.TagTreeService;
import com.deepway.adc.framework.tenant.core.aop.TenantIgnore;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.annotation.Resource;
import jakarta.annotation.security.PermitAll;
import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

/**
 * 管理后台标签树统一查询接口。
 */
@Tag(name = "管理后台 - 标签树查询")
@RestController
@RequestMapping("/tag-tree")
@Validated
public class TagTreeController {

    @Resource
    private TagTreeService tagTreeService;

    @GetMapping("/published")
    @Operation(summary = "获取全量当前上线可用标签树")
    @PermitAll
    @TenantIgnore
    public CommonResult<TagTreeRespVO> getPublishedTagTree() {
        return success(tagTreeService.getPublishedTagTree());
    }

    @GetMapping("/published/progress")
    @Operation(summary = "获取带打标进度的全量当前上线标签树")
    @PermitAll
    @TenantIgnore
    public CommonResult<TagTreeRespVO> getPublishedTagTreeWithProgress() {
        return success(tagTreeService.getPublishedTagTreeWithProgress());
    }

    @GetMapping("/current-change")
    @Operation(summary = "获取当前草稿全量标签树，无草稿时返回以上线树为基线的虚拟草稿")
    @PreAuthorize("@ss.hasPermission('mining:tag-tree:nodes')")
    public CommonResult<TagTreeCurrentChangeRespVO> getCurrentChangeTagTree() {
        return success(tagTreeService.getCurrentChangeTagTree());
    }

    @PostMapping("/nodes")
    @Operation(summary = "按层级获取标签树目录")
    @PreAuthorize("@ss.hasPermission('mining:tag-tree:nodes')")
    public CommonResult<TagTreeNodeListRespVO> getTagTreeNodeList(@Valid @RequestBody TagTreeNodeQueryReqVO tagTreeNodeQueryReqVO) {
        return success(tagTreeService.getTagTreeNodeList(tagTreeNodeQueryReqVO));
    }

    @PostMapping("/tags/page")
    @Operation(summary = "分页获取目录直接挂载的标签")
    @PreAuthorize("@ss.hasPermission('mining:tag-tree:tags:page')")
    public CommonResult<PageResult<TagTreeTagRespVO>> getTagTreeTagPage(@Valid @RequestBody TagTreeTagPageReqVO tagTreeTagPageReqVO) {
        return success(tagTreeService.getTagTreeTagPage(tagTreeTagPageReqVO));
    }

}
