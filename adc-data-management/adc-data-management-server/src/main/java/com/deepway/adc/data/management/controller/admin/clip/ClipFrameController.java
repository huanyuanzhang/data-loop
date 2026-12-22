package com.deepway.adc.data.management.controller.admin.clip;

import com.deepway.adc.data.management.controller.admin.clip.vo.ClipFrameBackfillReqVO;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipFrameBackfillRespVO;
import com.deepway.adc.data.management.service.clip.ClipFrameBackfillService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.annotation.Resource;
import jakarta.validation.Valid;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

/**
 * 管理后台 - CLIP 帧索引。
 *
 * <p>只有历史刷数这一个入口：日常写入走 clip-standardize-callback 消息，不需要人工干预。
 * 接口不加 @TenantIgnore——刷数要按每条 CLIP 自己的 tenant_id 写库，忽略租户会让插入丢掉租户。</p>
 */
@Tag(name = "管理后台 - CLIP 帧索引")
@RestController
@RequestMapping("/data/clip-frame")
@Validated
public class ClipFrameController {

    @Resource
    private ClipFrameBackfillService clipFrameBackfillService;

    @PostMapping("/backfill")
    @Operation(summary = "手动触发历史刷数：把 dm_clip 里已标准化的 CLIP 补齐到 dm_clip_frame（提交即返回，后台执行，全量覆盖重刷）")
    public CommonResult<ClipFrameBackfillRespVO> backfill(@RequestBody(required = false) @Valid ClipFrameBackfillReqVO reqVO) {
        return success(clipFrameBackfillService.startBackfill(reqVO));
    }
}
