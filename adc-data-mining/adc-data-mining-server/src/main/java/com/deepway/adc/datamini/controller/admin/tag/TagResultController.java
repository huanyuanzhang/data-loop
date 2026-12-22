package com.deepway.adc.datamini.controller.admin.tag;

import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.datamini.controller.vo.tag.TagResultBatchSaveReqVO;
import com.deepway.adc.datamini.controller.vo.tag.TagResultPageReqVO;
import com.deepway.adc.datamini.controller.vo.tag.TagResultPageRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagResultSourceSimpleRespVO;
import com.deepway.adc.datamini.service.TagResultService;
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

import java.util.List;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

/**
 * 管理后台实体标签结果接口。
 */
@Tag(name = "管理后台 - 标签结果")
@RestController
@RequestMapping("/tag-result")
@Validated
public class TagResultController {

    @Resource
    private TagResultService tagResultService;

    @PostMapping("/create")
    @Operation(summary = "批量写入标签结果")
    @PermitAll
    @TenantIgnore
    public CommonResult<Void> createTagResult(@Valid @RequestBody TagResultBatchSaveReqVO tagResultBatchSaveReqVO) {
        tagResultService.createResults(tagResultBatchSaveReqVO.getResults());
        return success(null);
    }

    @PostMapping("/page")
    @Operation(summary = "游标翻页检索标签结果")
    @PreAuthorize("@ss.hasPermission('mining:tag-result:query')")
    public CommonResult<TagResultPageRespVO> getTagResultPage(@Valid @RequestBody TagResultPageReqVO tagResultPageReqVO) {
        return success(tagResultService.getResultPage(tagResultPageReqVO));
    }

    @GetMapping("/result-source/list")
    @Operation(summary = "获取全部标签结果来源枚举，供检索条件下拉使用")
    @PreAuthorize("@ss.hasPermission('mining:tag-result:query')")
    public CommonResult<List<TagResultSourceSimpleRespVO>> getTagResultSourceList() {
        return success(tagResultService.listResultSources());
    }

}
