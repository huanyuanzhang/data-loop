package com.deepway.adc.datamini.controller.vo.mining;

import com.deepway.adc.datamini.controller.vo.clip.ClipQueryConditionReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.controller.vo.clip.MetadataFilterReqVO;
import com.deepway.adc.datamini.controller.vo.clip.TimeRangeReqVO;
import com.deepway.adc.datamini.framework.validation.MaxConditionDepth;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

import java.io.Serializable;
import java.util.List;

/**
 * 挖掘任务条件快照（C3）
 * <p>
 * 快照 = ClipQueryReqVO 剔除 page 与 sort 后的三要素；
 * 执行时还原为 {@code ClipQueryReqVO}（设计文档 3.4）。
 * collectTime 支持两种形态（互斥）：固定范围（start/end，回显具体日期到检索主页面）与
 * 相对时间（days，近 N 天；不回显日期，执行时以执行当日为终点物化，见 DtRangeResolver.materialize）。
 */
@Data
@Schema(description = "挖掘任务条件快照")
public class MiningTaskConditionSnapshotReqVO extends ClipQueryConditionReqVO {

}
