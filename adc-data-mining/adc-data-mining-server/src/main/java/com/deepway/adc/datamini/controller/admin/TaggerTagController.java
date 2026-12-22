package com.deepway.adc.datamini.controller.admin;

import com.deepway.adc.datamini.controller.vo.tagger.TaggerTagRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerTagSaveReqVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerTagSaveRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerTagValueTreeNodeRespVO;
import com.deepway.adc.datamini.service.tagger.TaggerTagService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.tenant.core.aop.TenantIgnore;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.annotation.Resource;
import jakarta.annotation.security.PermitAll;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * Tagger 标签关联控制器（统一前缀 /adc-data-mining/admin-api/taggerTag）
 * <p>
 * 清单以 tagger_code 定位（线上表无 tagger_id 列），写入前按当前发布标签树校验标签与取值。
 * <p>
 * 错误表达遵循项目约定：业务失败返回 HTTP 200 + CommonResult.error(code, msg)。
 */
@Tag(name = "Tagger 标签关联")
@RestController
@RequestMapping("/taggerTag")
public class TaggerTagController {

    @Resource
    private TaggerTagService taggerTagService;

    @Operation(summary = "标签关联列表（值粒度：一行一个标签值，NUMBER/STRING 行的 tagValue 为空、口径看 remark）")
    @GetMapping("/list")
    public CommonResult<List<TaggerTagRespVO>> list(
            @Parameter(description = "tagger 业务编码，必填；不校验是否已登记，未登记打标器的清单同样可读") @RequestParam("taggerCode") String taggerCode) {
        return CommonResult.success(taggerTagService.list(taggerCode));
    }

    @Operation(summary = "查询已打标签值树（全局口径，按标签树结构返回）")
    @GetMapping("/tagged-tags")
    @PermitAll
    @TenantIgnore
    public CommonResult<List<TaggerTagValueTreeNodeRespVO>> listTaggedTags() {
        return CommonResult.success(taggerTagService.listTaggedTagValueTree());
    }

    @Operation(summary = "查询未打标签值树（全局口径，按标签树结构返回）")
    @GetMapping("/untagged-tags")
    @PermitAll
    @TenantIgnore
    public CommonResult<List<TaggerTagValueTreeNodeRespVO>> listUntaggedTags() {
        return CommonResult.success(taggerTagService.listUntaggedTagValueTree());
    }

    @Operation(summary = "批量保存标签清单（整批校验、整批生效；已存在的活跃关联跳过，历史逻辑删除行复活复用，返回 added / skipped）")
    @PostMapping("/save")
    public CommonResult<TaggerTagSaveRespVO> save(@Valid @RequestBody TaggerTagSaveReqVO request) {
        return CommonResult.success(taggerTagService.batchSave(request.getTaggerCode(), request.getItems()));
    }

    @Operation(summary = "删除单条标签关联（逻辑删除；不存在或已删除返回 31008）")
    @PostMapping("/delete")
    public CommonResult<Boolean> delete(@Parameter(description = "标签关联 ID") @RequestParam("id") Long id) {
        return CommonResult.success(taggerTagService.delete(id));
    }

    @Operation(summary = "按标签维度删除该 tagger 名下这个标签的全部关联（逻辑删除；返回删除行数，0 也是正常结果）")
    @PostMapping("/deleteByTag")
    public CommonResult<Integer> deleteByTag(
            @Parameter(description = "tagger 业务编码，必填") @RequestParam("taggerCode") String taggerCode,
            @Parameter(description = "标签编码，必填") @RequestParam("tagCode") String tagCode) {
        return CommonResult.success(taggerTagService.deleteByTag(taggerCode, tagCode));
    }
}
