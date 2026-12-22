package com.deepway.adc.datamini.dal.mapper;

import com.deepway.adc.datamini.dal.dataobject.TaggerPipelineRunRefDO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

/**
 * 流水线 run 跟踪 Mapper（PostgreSQL pipeline_run_ref，设计文档 §4.5，batch:run = 1:N）
 */
@Mapper
public interface TaggerPipelineRunRefMapper {

    /**
     * 插入 run 跟踪记录（发起成功后）
     */
    int insert(TaggerPipelineRunRefDO runRef);

    /**
     * 按 (pipeline_id, pipeline_run_id) 查询（回调定位 / 反查）
     */
    TaggerPipelineRunRefDO selectByRun(@Param("pipelineId") String pipelineId,
                                 @Param("pipelineRunId") String pipelineRunId);

    /**
     * 按主键查询
     */
    TaggerPipelineRunRefDO selectById(@Param("id") Long id);

    /**
     * run 状态推进（CAS：仅未结算 PENDING 可推进，超时兜底与回调收齐结算先到先生效，§5.3）
     */
    int updateRunStatus(@Param("id") Long id,
                        @Param("runStatus") String runStatus,
                        @Param("finishedAt") java.time.LocalDateTime finishedAt);

    /**
     * 记录回调收到时间（首个回调到达）
     */
    int markCallbackReceived(@Param("id") Long id);

    /**
     * 结算（CAS：PENDING → SETTLED，同时落终态时间 finished_at，已有时不覆盖）
     */
    int markSettled(@Param("id") Long id);

    /**
     * 超时巡检扫描：run 未结算（PENDING）停留超过任务级 dispatch_timeout_sec（§4.5 阈值落定在任务行）
     */
    List<TaggerPipelineRunRefDO> selectTimeoutRuns(@Param("limit") int limit);

    /**
     * 任务名下在途 run 数（实例收尾清点：在途 = 未结算 run，§4.5 关键时序规则 3）
     */
    long countInflightByTask(@Param("taskId") Long taskId);

    /**
     * 批次名下全部 run
     */
    List<TaggerPipelineRunRefDO> selectByBatchId(@Param("batchId") Long batchId);
}
