package com.deepway.adc.data.collection.controller.admin.tagging;

import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagAccessCodePageReqVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagAccessCodeRespVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagAccessCodeSaveReqVO;
import com.deepway.adc.data.collection.service.tagging.TagAccessCodeService;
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
 * 管理后台 - 人员访问码。访问码是人员级凭证，不绑定计划。
 */
@Tag(name = "管理后台 - 人员访问码")
@RestController
@RequestMapping("/collection/tagging/access-code")
@Validated
@Slf4j
public class TagAccessCodeController {

    @Resource
    private TagAccessCodeService tagAccessCodeService;

    @PostMapping("/create")
    @Operation(summary = "创建访问码")
    public CommonResult<Long> createAccessCode(@Valid @RequestBody TagAccessCodeSaveReqVO reqVO) {
        return success(tagAccessCodeService.createAccessCode(reqVO));
    }

    @PutMapping("/update")
    @Operation(summary = "修改访问码")
    public CommonResult<Boolean> updateAccessCode(@Valid @RequestBody TagAccessCodeSaveReqVO reqVO) {
        tagAccessCodeService.updateAccessCode(reqVO);
        return success(true);
    }

    @PutMapping("/disable/{id}")
    @Operation(summary = "停用访问码")
    public CommonResult<Boolean> disableAccessCode(@PathVariable("id") Long id) {
        tagAccessCodeService.disableAccessCode(id);
        return success(true);
    }

    @GetMapping("/page")
    @Operation(summary = "分页查询访问码")
    public CommonResult<PageResult<TagAccessCodeRespVO>> getAccessCodePage(@Valid TagAccessCodePageReqVO reqVO) {
        return success(tagAccessCodeService.getAccessCodePage(reqVO));
    }
}
