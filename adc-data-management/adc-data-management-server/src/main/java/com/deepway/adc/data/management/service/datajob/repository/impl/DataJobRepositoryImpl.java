package com.deepway.adc.data.management.service.datajob.repository.impl;

import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.baomidou.mybatisplus.core.exceptions.MybatisPlusException;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.deepway.adc.data.management.service.datajob.constant.BizConstant;
import com.deepway.adc.data.management.service.datajob.entity.DataJobDO;
import com.deepway.adc.data.management.service.datajob.enums.StatusCause;
import com.deepway.adc.data.management.service.datajob.mapper.DataJobMapper;
import com.deepway.adc.data.management.service.datajob.repository.DataJobRepository;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.Assert;

import java.util.Date;
import java.util.List;
import java.util.Objects;

/**
 * 作业 Repository 实现
 */
@Repository
public class DataJobRepositoryImpl extends ServiceImpl<DataJobMapper, DataJobDO>
        implements DataJobRepository {

    @Override
    public List<DataJobDO> lockExistJobListByReqJobId(Long reqJobRowId) {
        return this.lambdaQuery()
                .eq(DataJobDO::getReqJobRowId, reqJobRowId)
                .ne(DataJobDO::getStatus, BizConstant.DataJob.STATUS_CANCEL)
                .last("for update")
                .list();
    }

    @Transactional(rollbackFor = Exception.class)
    @Override
    public void updateJobSubmitSuccess(DataJobDO dataJobDO, Runnable runnable) {
        Assert.isTrue(BizConstant.DataJob.STATUS_WAIT == dataJobDO.getStatus(),
                "作业提交成功，状态不符预期，已被更改");
        boolean updated = this.lambdaUpdate()
                .set(DataJobDO::getJobStartTime, dataJobDO.getJobStartTime())
                .set(DataJobDO::getStatus, BizConstant.DataJob.STATUS_PROGRESS)
                .eq(DataJobDO::getStatus, dataJobDO.getStatus())
                .eq(DataJobDO::getId, dataJobDO.getId())
                .update();
        if (!updated) {
            throw new MybatisPlusException("更新失败，状态已更改");
        }
        dataJobDO.setStatus(BizConstant.DataJob.STATUS_PROGRESS);
        runnable.run();
    }

    @Transactional(rollbackFor = Exception.class)
    @Override
    public void updateJobSubmitFail(DataJobDO dataJobDO) {
        Assert.isTrue(BizConstant.DataJob.STATUS_WAIT == dataJobDO.getStatus() ||
                        BizConstant.DataJob.STATUS_PROGRESS == dataJobDO.getStatus(),
                "作业提交失败，前置状态不符预期");
        Assert.isTrue(BizConstant.DataJob.Scene_Status_INIT == dataJobDO.getSceneDataStatus(),
                "作业提交失败，场景状态不符预期");
        boolean updated = this.lambdaUpdate()
                .set(DataJobDO::getJobStartTime, dataJobDO.getJobStartTime())
                .set(DataJobDO::getStatus, BizConstant.DataJob.STATUS_FAIL)
                .eq(DataJobDO::getStatus, dataJobDO.getStatus())
                .eq(DataJobDO::getSceneDataStatus, dataJobDO.getSceneDataStatus())
                .eq(DataJobDO::getId, dataJobDO.getId())
                .update();
        if (!updated) {
            throw new MybatisPlusException("更新失败，状态已更改");
        }
        dataJobDO.setStatus(BizConstant.DataJob.STATUS_FAIL);
    }

    @Transactional(rollbackFor = Exception.class)
    @Override
    public void updateJobReportSuccess(DataJobDO dataJobDO, Runnable runnable) {
        Assert.isTrue(BizConstant.DataJob.STATUS_WAIT == dataJobDO.getStatus() ||
                        BizConstant.DataJob.STATUS_PROGRESS == dataJobDO.getStatus() ||
                        BizConstant.DataJob.STATUS_UNKNOWN == dataJobDO.getStatus(),
                "作业报告提交成功，状态不符预期，已被更改");
        Assert.isTrue(BizConstant.DataJob.Scene_Status_INIT == dataJobDO.getSceneDataStatus(),
                "作业报告提交成功，场景状态不符预期，已被更改");
        Integer newStatus = null;
        if (BizConstant.DataJob.STATUS_WAIT == dataJobDO.getStatus()
                || BizConstant.DataJob.STATUS_UNKNOWN == dataJobDO.getStatus()) {
            newStatus = BizConstant.DataJob.STATUS_PROGRESS;
        }
        boolean updated = this.lambdaUpdate()
                .set(DataJobDO::getSceneDataStatus, BizConstant.DataJob.Scene_status_SLICE)
                .set(Objects.nonNull(newStatus), DataJobDO::getStatus, newStatus)
                .eq(DataJobDO::getSceneDataStatus, dataJobDO.getSceneDataStatus())
                .eq(DataJobDO::getStatus, dataJobDO.getStatus())
                .eq(DataJobDO::getId, dataJobDO.getId())
                .update();
        if (!updated) {
            throw new MybatisPlusException("更新失败，状态已更改");
        }
        if (BizConstant.DataJob.STATUS_WAIT == dataJobDO.getStatus()) {
            runnable.run();
        }
        dataJobDO.setStatus(newStatus != null ? newStatus : dataJobDO.getStatus());
        dataJobDO.setSceneDataStatus(BizConstant.DataJob.Scene_status_SLICE);
    }

    @Transactional(rollbackFor = Exception.class)
    @Override
    public void updateJobSceneStatus(DataJobDO dataJobDO, Integer newSceneStatus) {
        boolean updated = this.lambdaUpdate()
                .set(DataJobDO::getSceneDataStatus, newSceneStatus)
                .eq(DataJobDO::getSceneDataStatus, dataJobDO.getSceneDataStatus())
                .eq(DataJobDO::getId, dataJobDO.getId())
                .update();
        if (!updated) {
            throw new MybatisPlusException("更新失败，状态已更改");
        }
    }

    @Transactional(rollbackFor = Exception.class)
    @Override
    public void updateJobSceneStatusOver(DataJobDO dataJobDO, Integer newSceneStatus, Integer newStatus) {
        boolean updated = this.lambdaUpdate()
                .set(DataJobDO::getSceneDataStatus, newSceneStatus)
                .set(DataJobDO::getStatus, newStatus)
                .set(DataJobDO::getJobEndTime, new Date())
                .eq(DataJobDO::getSceneDataStatus, dataJobDO.getSceneDataStatus())
                .eq(DataJobDO::getId, dataJobDO.getId())
                .update();
        if (!updated) {
            throw new MybatisPlusException("更新失败，状态已更改");
        }
        dataJobDO.setSceneDataStatus(newSceneStatus);
        dataJobDO.setStatus(newStatus);
    }

    @Transactional(rollbackFor = Exception.class)
    @Override
    public void updateJobUnknown(DataJobDO jobDO, String code, String msg) {
        Assert.isTrue(BizConstant.DataJob.STATUS_WAIT == jobDO.getStatus() ||
                        BizConstant.DataJob.STATUS_PROGRESS == jobDO.getStatus() ||
                        BizConstant.DataJob.STATUS_UNKNOWN == jobDO.getStatus(),
                "作业报告未知状态，原状态不符预期，已被更改");
        boolean updated = this.lambdaUpdate()
                .set(DataJobDO::getStatus, BizConstant.DataJob.STATUS_UNKNOWN)
                .set(DataJobDO::getCauseCode, code)
                .set(DataJobDO::getCauseMsg, msg)
                .eq(DataJobDO::getStatus, jobDO.getStatus())
                .eq(DataJobDO::getId, jobDO.getId())
                .update();
        if (!updated) {
            throw new MybatisPlusException("更新失败，状态已更改");
        }
        jobDO.setStatus(BizConstant.DataJob.STATUS_UNKNOWN);
    }

    @Override
    public void updateJobStatusCause(DataJobDO jobDO, String code, String msg) {
        boolean updated = this.lambdaUpdate()
                .set(DataJobDO::getCauseCode, code)
                .set(DataJobDO::getCauseMsg, msg)
                .eq(DataJobDO::getStatus, jobDO.getStatus())
                .eq(DataJobDO::getId, jobDO.getId())
                .update();
        if (!updated) {
            throw new MybatisPlusException("更新失败，状态已更改");
        }
    }

    @Override
    public int cancelActiveJobsByReqRowIds(List<Long> reqJobRowIds, String causeCode, String causeMsg) {
        if (reqJobRowIds == null || reqJobRowIds.isEmpty()) {
            return 0;
        }
        LambdaUpdateWrapper<DataJobDO> wrapper = new LambdaUpdateWrapper<DataJobDO>()
                .set(DataJobDO::getStatus, BizConstant.DataJob.STATUS_CANCEL)
                .set(DataJobDO::getCauseCode, causeCode)
                .set(DataJobDO::getCauseMsg, causeMsg)
                .in(DataJobDO::getReqJobRowId, reqJobRowIds)
                .notIn(DataJobDO::getStatus,
                        BizConstant.DataJob.STATUS_SUCCESS,
                        BizConstant.DataJob.STATUS_CANCEL);
        return baseMapper.update(null, wrapper);
    }

    @Override
    public int cancelActiveJobsByReqJobId(String reqJobId, String causeCode, String causeMsg) {
        LambdaUpdateWrapper<DataJobDO> wrapper = new LambdaUpdateWrapper<DataJobDO>()
                .set(DataJobDO::getStatus, BizConstant.DataJob.STATUS_CANCEL)
                .set(DataJobDO::getCauseCode, causeCode)
                .set(DataJobDO::getCauseMsg, causeMsg)
                .eq(DataJobDO::getReqJobId, reqJobId)
                .notIn(DataJobDO::getStatus,
                        BizConstant.DataJob.STATUS_SUCCESS,
                        BizConstant.DataJob.STATUS_CANCEL);
        return baseMapper.update(null, wrapper);
    }
}
