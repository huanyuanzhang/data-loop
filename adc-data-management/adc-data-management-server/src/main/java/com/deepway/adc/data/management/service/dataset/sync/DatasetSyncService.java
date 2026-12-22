package com.deepway.adc.data.management.service.dataset.sync;

import com.deepway.adc.data.management.controller.admin.dataset.sync.vo.DatasetSyncReplicaMatrixRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.sync.vo.DatasetSyncTaskClipPageReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.sync.vo.DatasetSyncTaskClipRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.sync.vo.DatasetSyncTaskCreateReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.sync.vo.DatasetSyncTaskCreateRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.sync.vo.DatasetSyncTaskPageReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.sync.vo.DatasetSyncTaskRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.sync.vo.DatasetSyncWithoutRecordReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.sync.vo.DatasetSyncWithoutRecordRespVO;
import com.deepway.adc.data.management.service.pipeline.response.PipelineCallBackResponse;
import com.deepway.adc.framework.common.pojo.PageResult;

/**
 * 数据集版本跨云同步 Service
 */
public interface DatasetSyncService {

    /**
     * 创建同步任务（原子准入 + 快速路径 + 明细落库 + 提交流水线）
     *
     * @return taskId/taskNo/existed
     */
    DatasetSyncTaskCreateRespVO createTask(DatasetSyncTaskCreateReqVO reqVO);

    /**
     * 重试未完成 Clip：同一任务行 attempt+1 原位重置，仅重置 FAILED/PENDING 行；
     * force=true 强制重同步：删除目标 _SYNC_SUCCESS、副本置未就绪、全部明细行重置 PENDING 后整体重跑
     */
    void retryTask(Long id, boolean force);

    /**
     * 取消同步：任务置 CANCELLED，明细 PENDING 行置 CANCELLED（SUCCEEDED/SKIPPED 保留）
     */
    void cancelTask(Long id);

    DatasetSyncTaskRespVO getTask(Long id);

    PageResult<DatasetSyncTaskRespVO> getTaskPage(DatasetSyncTaskPageReqVO reqVO);

    /**
     * 进度抽屉 Clip 明细（页码分页 + 状态筛选）
     */
    PageResult<DatasetSyncTaskClipRespVO> getTaskClips(Long id, DatasetSyncTaskClipPageReqVO reqVO);

    /**
     * 副本矩阵（行=版本，列=同步目标）
     */
    DatasetSyncReplicaMatrixRespVO getReplicaMatrix(Long datasetId);

    /**
     * 内部接口：未同步 Clip 清单（不区分任务，跨任务复用成功记录）
     */
    DatasetSyncWithoutRecordRespVO listClipsWithoutRecord(DatasetSyncWithoutRecordReqVO reqVO);

    /**
     * 消费批量终态：幂等落库 + 重算计数 + 全终态触发收敛/失败
     */
    void consumeBatchTerminal(PipelineCallBackResponse message);

    /**
     * 兜底收敛：明细全部终态时推进任务（任一失败 → FAILED；全部成功/跳过 → 收敛写标记 + 副本 AVAILABLE）；
     * 仅活动任务生效，供兜底定时任务在 failAllPending 之后调用
     */
    void convergeTaskIfComplete(Long taskId);
}
