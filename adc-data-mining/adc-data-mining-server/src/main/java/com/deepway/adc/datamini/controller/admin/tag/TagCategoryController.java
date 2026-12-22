package com.deepway.adc.datamini.controller.admin.tag;

import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.datamini.controller.vo.tag.TagCategorySaveReqVO;
import com.deepway.adc.datamini.controller.vo.tag.TagCategoryStatusReqVO;
import com.deepway.adc.datamini.service.TagCategoryService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.annotation.Resource;
import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

/**
 * 管理后台标签目录接口。
 *
 * <p>Controller 只负责参数校验和统一响应封装，业务对象转换由 Service 层完成。</p>
 */
@Tag(name = "管理后台 - 标签目录")
@RestController
@RequestMapping("/tag-category")
@Validated
public class TagCategoryController {

    @Resource
    private TagCategoryService tagCategoryService;

    @PostMapping("/save")
    @Operation(summary = "在草稿版本中新增或修改标签目录")
    @PreAuthorize("@ss.hasPermission('mining:tag-category:save')")
    public CommonResult<String> saveTagCategory(@Valid @RequestBody TagCategorySaveReqVO tagCategorySaveReqVO) {
        return success(tagCategoryService.saveCategory(tagCategorySaveReqVO));
    }

    @PostMapping("/change-status")
    @Operation(summary = "在草稿版本中启用或下线标签目录")
    @PreAuthorize("@ss.hasPermission('mining:tag-category:change-status')")
    public CommonResult<Boolean> changeTagCategoryStatus(@Valid @RequestBody TagCategoryStatusReqVO tagCategoryStatusReqVO) {
        tagCategoryService.changeStatus(tagCategoryStatusReqVO.getCategoryCode(), tagCategoryStatusReqVO.getStatus());
        return success(true);
    }

    @PostMapping("/delete")
    @Operation(summary = "在草稿版本中删除标签目录")
    @Parameter(name = "categoryCode", required = true)
    @PreAuthorize("@ss.hasPermission('mining:tag-category:delete')")
    public CommonResult<Boolean> deleteTagCategory(@RequestParam("categoryCode") String tagCategoryCode) {
        tagCategoryService.deleteCategory(tagCategoryCode);
        return success(true);
    }

}
