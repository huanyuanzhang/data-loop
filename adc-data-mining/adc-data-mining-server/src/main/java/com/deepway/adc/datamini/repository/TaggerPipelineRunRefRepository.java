package com.deepway.adc.datamini.repository;

import com.deepway.adc.datamini.dal.dataobject.TaggerPipelineRunRefDO;
import com.deepway.adc.datamini.dal.mapper.TaggerPipelineRunRefMapper;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 流水线 run 跟踪 Repository（PostgreSQL pipeline_run_ref，设计文档 §4.5，batch:run = 1:N），
 * 单层委托 {@link TaggerPipelineRunRefMapper}，集中收敛 run_ref 的发起落库、回调定位、
 * CAS 状态推进与收尾清点入口。
 */
@Repository
public class TaggerPipelineRunRefRepository {

    @Resource
    private TaggerPipelineRunRefMapper pipelineRunRefMapper;

    /**
     * 插入 run 跟踪记录（发起成功后）
     */
    public int insert(TaggerPipelineRunRefDO runRef) {
        return pipelineRunRefMapper.insert(runRef);
    }

    /**
     * 按 (pipeline_id, pipeline_run_id) 查询（回调定位 / 反查）
     */
    public TaggerPipelineRunRefDO selectByRun(String pipelineId, String pipelineRunId) {
        return pipelineRunRefMapper.selectByRun(pipelineId, pipelineRunId);
    }

    /**
     * 按主键查询
     */
    public TaggerPipelineRunRefDO selectById(Long id) {
        return pipelineRunRefMapper.selectById(id);
    }

    /**
     * run 状态推进（CAS：仅未结算 PENDING 可推进，超时兜底与回调收齐结算先到先生效，§5.3）
     */
    public int updateRunStatus(Long id, String runStatus, LocalDateTime finishedAt) {
        return pipelineRunRefMapper.updateRunStatus(id, runStatus, finishedAt);
    }

    /**
     * 记录回调收到时间（首个回调到达）
     */
    public int markCallbackReceived(Long id) {
        return pipelineRunRefMapper.markCallbackReceived(id);
    }

    /**
     * 结算（CAS：PENDING → SETTLED，同时落终态时间 finished_at，已有时不覆盖）
     */
    public int markSettled(Long id) {
        return pipelineRunRefMapper.markSettled(id);
    }

    /**
     * 超时巡检扫描：run 未结算（PENDING）停留超过任务级 dispatch_timeout_sec（§4.5 阈值落定在任务行）
     */
    public List<TaggerPipelineRunRefDO> selectTimeoutRuns(int limit) {
        return pipelineRunRefMapper.selectTimeoutRuns(limit);
    }

    /**
     * 任务名下在途 run 数（实例收尾清点：在途 = 未结算 run，§4.5 关键时序规则 3）
     */
    public long countInflightByTask(Long taskId) {
        return pipelineRunRefMapper.countInflightByTask(taskId);
    }

    /**
     * 批次名下全部 run
     */
    public List<TaggerPipelineRunRefDO> selectByBatchId(Long batchId) {
        return pipelineRunRefMapper.selectByBatchId(batchId);
    }
}
