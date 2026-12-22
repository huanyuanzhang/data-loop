package com.deepway.adc.datamini.controller.admin;

import com.deepway.adc.datamini.controller.vo.tagger.TaggerFullCreateReqVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerUpdateReqVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerPageRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerPipelineMetadataRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerDetailRespVO;
import com.deepway.adc.datamini.dal.dataobject.TaggerScopeDO;
import com.deepway.adc.datamini.enums.ClipSourceTypeEnum;
import com.deepway.adc.datamini.service.tagger.TaggerService;
import com.deepway.adc.datamini.service.tagger.platform.HttpPipelinePlatformClient;
import com.deepway.adc.framework.common.pojo.CommonResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.Arrays;
import java.util.List;
import java.util.stream.Stream;

/**
 * Tagger 管理控制器（统一前缀 /adc-data-mining/admin-api/tagger，G1 列表 / G2 详情）
 * <p>
 * 错误表达遵循项目约定（H18）：业务失败返回 HTTP 200 + CommonResult.error(code, msg)。
 */
@Tag(name = "Tagger 管理")
@RestController
@RequestMapping("/tagger")
@RequiredArgsConstructor
public class TaggerController {

    private final TaggerService taggerService;
    private final HttpPipelinePlatformClient pipelinePlatformClient;

    @Operation(summary = "一站式创建（基础信息 + 版本登记/激活 + 流水线绑定 + 适用范围 + 标签关联，单事务；初始建档用，后续调整走单项接口）")
    @PostMapping("/create/full")
    public CommonResult<TaggerDetailRespVO> createFull(@Valid @RequestBody TaggerFullCreateReqVO request) {
        return CommonResult.success(taggerService.createFull(request));
    }

    @Operation(summary = "更新基础信息")
    @PostMapping("/update")
    public CommonResult<Boolean> update(@Valid @RequestBody TaggerUpdateReqVO request) {
        taggerService.updateBase(request.getId(), request.getTaggerName(), request.getOwner(),
                request.getDescription());
        return CommonResult.success(true);
    }

    @Operation(summary = "绑定/改绑/解绑流水线（pipelineId 为空表示解绑；建议下线后操作）")
    @PostMapping("/bind")
    public CommonResult<Boolean> bind(@Parameter(description = "tagger ID") @RequestParam("id") Long id,
            @Parameter(description = "流水线 ID，空表示解绑") @RequestParam(value = "pipelineId", required = false)
            String pipelineId) {
        taggerService.bindPipeline(id, pipelineId);
        return CommonResult.success(true);
    }

    @Operation(summary = "上线（配置把关：需 ACTIVE 版本 + 已绑定流水线）")
    @PostMapping("/online")
    public CommonResult<Boolean> online(@Parameter(description = "tagger ID") @RequestParam("id") Long id) {
        taggerService.online(id);
        return CommonResult.success(true);
    }

    @Operation(summary = "下线（不再派生新缺口，账本不受影响）")
    @PostMapping("/offline")
    public CommonResult<Boolean> offline(@Parameter(description = "tagger ID") @RequestParam("id") Long id) {
        taggerService.offline(id);
        return CommonResult.success(true);
    }

    @Operation(summary = "tagger 基础信息")
    @GetMapping("/get")
    public CommonResult<TaggerRespVO> get(@Parameter(description = "tagger ID") @RequestParam("id") Long id) {
        return CommonResult.success(taggerService.get(id));
    }

    @Operation(summary = "详情聚合（基础信息（含绑定流水线）+ 版本历史 + 适用范围）")
    @GetMapping("/get/detail")
    public CommonResult<TaggerDetailRespVO> detail(@Parameter(description = "tagger ID") @RequestParam("id") Long id) {
        return CommonResult.success(taggerService.detail(id));
    }

    @Operation(summary = "分页列表（每行带标签个数；支持按标签反查，tagCode 可再叠加 tagValue 收窄到具体取值）")
    @GetMapping("/page")
    public CommonResult<TaggerPageRespVO> page(
            @Parameter(description = "关键字（匹配编码/名称/责任人）") @RequestParam(value = "keyword", required = false) String keyword,
            @Parameter(description = "状态过滤，逗号分隔 ONLINE,OFFLINE") @RequestParam(value = "status", required = false) String status,
            @Parameter(description = "标签反查：标签编码，可空") @RequestParam(value = "tagCode", required = false) String tagCode,
            @Parameter(description = "标签反查：标签值，必须与 tagCode 一起传，仅对 ENUM 标签有意义；空表示该标签全部取值") @RequestParam(value = "tagValue", required = false) String tagValue,
            @RequestParam(value = "pageNum", defaultValue = "1") int pageNum,
            @RequestParam(value = "pageSize", defaultValue = "20") int pageSize) {
        List<String> statuses = status == null || status.isBlank()
                ? List.of() : Arrays.stream(status.split(",")).map(String::trim).filter(s -> !s.isEmpty()).toList();
        return CommonResult.success(taggerService.pageQuery(keyword, statuses, tagCode, tagValue, pageNum, pageSize));
    }

    @Operation(summary = "表单字典：平台侧已知流水线元信息（F2 只读同步，P0 来自 stub 配置）+ 来源类型枚举（SourceType，供适用范围下拉；首位 ALL 表示适用全部来源类型）")
    @GetMapping("/pipeline/metadata")
    public CommonResult<TaggerPipelineMetadataRespVO> pipelineMetadata() {
        TaggerPipelineMetadataRespVO result = new TaggerPipelineMetadataRespVO();
        result.setPipelines(pipelinePlatformClient.listKnownPipelines());
        result.setSourceTypes(Stream.concat(Stream.of(TaggerScopeDO.SOURCE_TYPE_ALL),
                Arrays.stream(ClipSourceTypeEnum.values()).map(Enum::name)).toList());
        return CommonResult.success(result);
    }
}
