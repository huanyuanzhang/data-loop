package com.deepway.adc.data.management.service.clip;

import com.deepway.adc.data.management.controller.admin.clip.vo.ClipFrameBackfillReqVO;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipFrameBackfillRespVO;

/**
 * CLIP 帧索引历史刷数 Service。
 *
 * <p>把 {@code dm_clip} 里已标准化（process_status = STANDARDIZED）但还没进 {@code dm_clip_frame} 的历史 CLIP 补齐：
 * 按 clip_path 拼出 latest.json 取当前生效版本，再取 index.json 的帧号覆盖写入。全量覆盖重刷，重复跑结果一致。</p>
 *
 * <p>与消息链路的分工：{@link ClipFrameService} 负责单条 CLIP 怎么刷，本 Service 只负责编排——
 * 游标分页取数、并发调度、按租户切上下文、计数与汇总日志。管理后台手动触发，不挂定时任务。</p>
 */
public interface ClipFrameBackfillService {

    /**
     * 提交一次刷数：立即返回回执，实际处理在后台线程里跑。
     *
     * <p>已有一个批次在跑时不排队、不并发，直接回 {@code started = false}。</p>
     *
     * @param reqVO limit（空 = 全量）与 concurrency（空 = 默认 4）
     * @return 是否启动、本次规模与并发度
     */
    ClipFrameBackfillRespVO startBackfill(ClipFrameBackfillReqVO reqVO);
}
