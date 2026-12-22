package com.deepway.adc.datamini.controller.admin.tag;

import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.datamini.controller.vo.tag.TagDefinitionSaveReqVO;
import com.deepway.adc.datamini.service.TagDefinitionService;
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
 * 管理后台标签定义接口。
 */
@Tag(name = "管理后台 - 标签定义")
@RestController
@RequestMapping("/tag-definition")
@Validated
public class TagDefinitionController {

    @Resource
    private TagDefinitionService tagDefinitionService;

    @PostMapping("/save")
    @Operation(summary = "在草稿版本中新增或修改标签")
    @PreAuthorize("@ss.hasPermission('mining:tag-definition:save')")
    public CommonResult<String> saveTagDefinition(@Valid @RequestBody TagDefinitionSaveReqVO tagDefinitionSaveReqVO) {
        return success(tagDefinitionService.saveDefinition(tagDefinitionSaveReqVO));
    }

    @PostMapping("/delete")
    @Operation(summary = "在草稿版本中删除标签")
    @Parameter(name = "tagCode", required = true)
    @PreAuthorize("@ss.hasPermission('mining:tag-definition:delete')")
    public CommonResult<Boolean> deleteTagDefinition(@RequestParam("tagCode") String tagDefinitionCode) {
        tagDefinitionService.deleteDefinition(tagDefinitionCode);
        return success(true);
    }

}
