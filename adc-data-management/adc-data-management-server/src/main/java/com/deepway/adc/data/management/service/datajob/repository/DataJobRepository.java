package com.deepway.adc.data.management.service.datajob.repository;

import com.baomidou.mybatisplus.extension.service.IService;
import com.deepway.adc.data.management.service.datajob.entity.DataJobDO;

import java.util.List;

/**
 * 作业 Repository
 */
public interface DataJobRepository extends IService<DataJobDO> {

    List<DataJobDO> lockExistJobListByReqJobId(Long reqJobRowId);

    /**
     * 作业下发成功：状态 0(WAIT) => 1(PROGRESS)
     */
    void updateJobSubmitSuccess(DataJobDO dataJobDO, Runnable runnable);

    /**
     * 作业下发失败：状态 => 3(FAIL)
     */
    void updateJobSubmitFail(DataJobDO dataJobDO);

    /**
     * 作业报告提交成功：sceneStatus 0 => 1(切片中)
     */
    void updateJobReportSuccess(DataJobDO dataJobDO, Runnable runnable);

    /**
     * 更新作业场景状态
     */
    void updateJobSceneStatus(DataJobDO dataJobDO, Integer newSceneStatus);

    /**
     * 更新作业场景终结状态（同时更新 jobStatus 和 jobEndTime）
     */
    void updateJobSceneStatusOver(DataJobDO dataJobDO, Integer newSceneStatus, Integer newStatus);

    /**
     * 将作业标记为未知状态
     */
    void updateJobUnknown(DataJobDO jobDO, String code, String msg);

    /**
     * 更新作业原因码和描述
     */
    void updateJobStatusCause(DataJobDO jobDO, String code, String msg);

    /**
     * 级联取消指定作业请求下的活跃作业，支持自定义原因码和描述
     */
    int cancelActiveJobsByReqRowIds(List<Long> reqJobRowIds, String causeCode, String causeMsg);

    /**
     * 级联取消指定 reqJobId 下的活跃作业（非终态），支持自定义原因码和描述
     */
    int cancelActiveJobsByReqJobId(String reqJobId, String causeCode, String causeMsg);
}
