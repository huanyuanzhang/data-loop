package com.deepway.adc.data.management.controller.admin.dataset;

import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetItemAddReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetItemBatchAddClipsReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetItemBatchAddClipsRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetItemPageReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetItemRemoveReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetItemRespVO;
import com.deepway.adc.data.management.service.dataset.DatasetItemService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.common.pojo.PageResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import lombok.RequiredArgsConstructor;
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
 * 管理后台 - 数据集条目
 */
@Tag(name = "管理后台 - 数据集条目")
@RestController
@RequestMapping("/data/dataset")
@Validated
@RequiredArgsConstructor
public class DatasetItemController {

    private final DatasetItemService datasetItemService;

    @PostMapping("/items/page")
    @Operation(summary = "根据版本 ID 分页获取数据集条目")
    public CommonResult<PageResult<DatasetItemRespVO>> getItemPage(@RequestBody DatasetItemPageReqVO reqVO) {
        return success(datasetItemService.getItemPage(reqVO));
    }

    @GetMapping("/items/list")
    @Operation(summary = "根据版本 ID 获取全部数据集条目")
    public CommonResult<List<DatasetItemRespVO>> listItems(
            @RequestParam @NotNull(message = "版本 ID 不能为空") Long versionId) {
        return success(datasetItemService.listByVersionId(versionId));
    }

    @PostMapping("/items/remove")
    @Operation(summary = "批量移除条目（仅草稿（BUILDING）状态）")
    public CommonResult<Integer> removeItems(@Valid @RequestBody DatasetItemRemoveReqVO reqVO) {
        return success(datasetItemService.removeItems(reqVO));
    }

    @PostMapping("/items/batch-add-clips")
    @Operation(summary = "人工勾选 clipNos 添加到数据集（自动复用/创建草稿（BUILDING），可选加入即发布）")
    public CommonResult<DatasetItemBatchAddClipsRespVO> batchAddClips(@Valid @RequestBody DatasetItemBatchAddClipsReqVO reqVO) {
        return success(datasetItemService.addClipsToDataset(reqVO.getDatasetId(), reqVO.getClipNoList(),
                reqVO.getPublish(), reqVO.getPublishUseType()));
    }
}
