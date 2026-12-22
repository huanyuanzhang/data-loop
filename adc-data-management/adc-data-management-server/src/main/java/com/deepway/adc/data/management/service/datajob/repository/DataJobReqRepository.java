package com.deepway.adc.data.management.service.datajob.repository;

import com.baomidou.mybatisplus.extension.service.IService;
import com.deepway.adc.data.management.service.datajob.entity.DataJobDO;
import com.deepway.adc.data.management.service.datajob.entity.DataJobReqDO;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

/**
 * 作业请求 Repository
 */
public interface DataJobReqRepository extends IService<DataJobReqDO> {

    DataJobReqDO lockByReqJobIdForUpdate(String reqJobId);

    @Transactional(rollbackFor = Exception.class)
    void modifyReqJobUpdateCancel(DataJobReqDO reqDO);

    /**
     * 取消作业请求，支持自定义原因码和描述
     */
    @Transactional(rollbackFor = Exception.class)
    void modifyReqJobUpdateCancel(DataJobReqDO reqDO, String causeCode, String causeMsg);

    @Transactional(rollbackFor = Exception.class)
    void updateReqJobDispatch(DataJobReqDO reqDO, List<DataJobDO> jobDOList);

    @Transactional(rollbackFor = Exception.class)
    void updateReqJobWait(DataJobReqDO reqDO, Runnable runnable);

    @Transactional(rollbackFor = Exception.class)
    void updateReqJobUnknown(DataJobReqDO reqDO, String code, String msg);

    @Transactional(rollbackFor = Exception.class)
    void syncUpdateReqJobOver(DataJobReqDO reqDO, Runnable runnable);

    @Transactional(rollbackFor = Exception.class)
    void syncUpdateReqJobOver(DataJobReqDO reqDO, int reqStatus, Runnable runnable);

    /**
     * 将指定 reqJobId 前缀下的终态请求（FINISH/PART_SUCCESS/FAIL）置为 CANCEL，
     * 用于参数变更重建场景，使 lockByReqJobIdForUpdate 不再命中旧记录。
     */
    int cancelTerminalReqsByPrefix(String reqJobIdPrefix, String causeCode, String causeMsg);

    /**
     * 将指定 reqJobId 下未完成的请求（INIT/WAIT/PROGRESS/FAIL/UNKNOWN）置为 CANCEL，
     * 已完成（FINISH/PART_SUCCESS）的保持不变。
     * 用于事件作废场景：未下发的不再下发、在跑的不再重试，失败任务也不会被重新拉起。
     */
    int cancelUnfinishedReqsByReqJobId(String reqJobId, String causeCode, String causeMsg);
}
