package com.deepway.adc.data.collection.controller.admin.trigger;

import com.deepway.adc.data.collection.controller.admin.trigger.vo.UploadRuleEngineConflictRespVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.UploadRuleEnginePageReqVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.UploadRuleEngineRespVO;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.UploadRuleEngineSaveReqVO;
import com.deepway.adc.data.collection.service.trigger.UploadRuleEngineService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.common.pojo.PageResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

@Slf4j
@Tag(name = "管理后台 - 上传规则引擎配置")
@RestController
@RequestMapping("/collection/upload-rule-engine")
@Validated
@RequiredArgsConstructor
public class UploadRuleEngineController {

    private final UploadRuleEngineService uploadRuleEngineService;

    @GetMapping("/page")
    @Operation(summary = "分页查询上传规则引擎列表")
    public CommonResult<PageResult<UploadRuleEngineRespVO>> listUploadRuleEngines(@Valid UploadRuleEnginePageReqVO reqVO) {
        return success(uploadRuleEngineService.listUploadRuleEngines(reqVO));
    }

    @GetMapping("/get")
    @Operation(summary = "查询上传规则引擎详情")
    public CommonResult<UploadRuleEngineRespVO> getUploadRuleEngine(@RequestParam Long id) {
        return success(uploadRuleEngineService.getUploadRuleEngine(id));
    }

    @PostMapping("/create")
    @Operation(summary = "创建上传规则引擎（字段必填由前端保证）")
    public CommonResult<UploadRuleEngineRespVO> createUploadRuleEngine(@Valid @RequestBody UploadRuleEngineSaveReqVO reqVO) {
        return success(uploadRuleEngineService.createUploadRuleEngine(reqVO));
    }

    @PutMapping("/{id}")
    @Operation(summary = "更新上传规则引擎（部分更新，字段不传表示不修改；启用/停用只传 enabled 即可）")
    public CommonResult<UploadRuleEngineRespVO> updateUploadRuleEngine(@PathVariable Long id,
                                                                       @Valid @RequestBody UploadRuleEngineSaveReqVO reqVO) {
        return success(uploadRuleEngineService.updateUploadRuleEngine(id, reqVO));
    }

    @DeleteMapping("/{id}")
    @Operation(summary = "删除上传规则引擎")
    public CommonResult<Void> deleteUploadRuleEngine(@PathVariable Long id) {
        uploadRuleEngineService.deleteUploadRuleEngine(id);
        return success(null);
    }

    @GetMapping("/conflicts")
    @Operation(summary = "检测上传规则引擎冲突（车型与规则重叠且版本范围无法区分）")
    public CommonResult<List<UploadRuleEngineConflictRespVO>> analyzeUploadRuleEngineConflicts() {
        return success(uploadRuleEngineService.analyzeConflicts());
    }
}