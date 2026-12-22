package com.deepway.adc.data.management.service.datajob.repository.impl;

import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.baomidou.mybatisplus.core.exceptions.MybatisPlusException;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.deepway.adc.data.management.service.datajob.constant.BizConstant;
import com.deepway.adc.data.management.service.datajob.entity.DataJobDO;
import com.deepway.adc.data.management.service.datajob.entity.DataJobReqDO;
import com.deepway.adc.data.management.service.datajob.enums.StatusCause;
import com.deepway.adc.data.management.service.datajob.mapper.DataJobReqMapper;
import com.deepway.adc.data.management.service.datajob.repository.DataJobRepository;
import com.deepway.adc.data.management.service.datajob.repository.DataJobReqRepository;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.Assert;

import jakarta.annotation.Resource;
import java.util.List;
import java.util.Optional;

/**
 * 作业请求 Repository 实现
 */
@Slf4j
@Repository
public class DataJobReqRepositoryImpl extends ServiceImpl<DataJobReqMapper, DataJobReqDO>
        implements DataJobReqRepository {

    @Resource
    DataJobRepository dataJobRepository;

    @Override
    public DataJobReqDO lockByReqJobIdForUpdate(String reqJobId) {
        return lambdaQuery()
                .eq(DataJobReqDO::getReqJobId, reqJobId)
                .ne(DataJobReqDO::getStatus, BizConstant.DataJobReq.STATUS_CANCEL)
                .last("limit 1 for update")
                .one();
    }

    @Transactional(rollbackFor = Exception.class)
    @Override
    public void modifyReqJobUpdateCancel(DataJobReqDO reqDO) {
        modifyReqJobUpdateCancel(reqDO, StatusCause.MODIFY_CANCEL.getCode(),
                StatusCause.MODIFY_CANCEL.getDesc());
    }

    @Transactional(rollbackFor = Exception.class)
    @Override
    public void modifyReqJobUpdateCancel(DataJobReqDO reqDO, String causeCode, String causeMsg) {
        String msg = reqDO.getStatus() + "->取消（" + causeMsg + "）";
        boolean b1 = this.lambdaUpdate()
                .set(DataJobReqDO::getStatus, BizConstant.DataJobReq.STATUS_CANCEL)
                .set(DataJobReqDO::getCauseCode, causeCode)
                .set(DataJobReqDO::getCauseMsg, msg)
                .eq(DataJobReqDO::getStatus, reqDO.getStatus())
                .eq(DataJobReqDO::getId, reqDO.getId())
                .update();
        if (!b1) {
            throw new MybatisPlusException("modifyReqJobUpdateCancel更新失败,状态已更改");
        }
        reqDO.setStatus(BizConstant.DataJobReq.STATUS_CANCEL);
    }

    @Transactional(rollbackFor = Exception.class)
    @Override
    public void updateReqJobDispatch(DataJobReqDO reqDO, List<DataJobDO> jobDOList) {
        Assert.isTrue(BizConstant.DataJobReq.STATUS_INIT == reqDO.getStatus() ||
                        BizConstant.DataJobReq.STATUS_WAIT == reqDO.getStatus() ||
                        BizConstant.DataJobReq.STATUS_PROGRESS == reqDO.getStatus() ||
                        BizConstant.DataJobReq.STATUS_FAIL == reqDO.getStatus(),
                "作业需求分发,前置状态已被更改,此次更新取消");
        Integer newJobCount = Optional.ofNullable(reqDO.getJobCount()).map(c -> c + jobDOList.size()).orElse(0);
        Integer newJobVersion = Optional.ofNullable(reqDO.getJobVersion()).map(v -> v + 1).orElse(0);
        boolean b1 = this.lambdaUpdate()
                .set(DataJobReqDO::getJobCount, newJobCount)
                .set(DataJobReqDO::getJobVersion, newJobVersion)
                .set(DataJobReqDO::getStatus, BizConstant.DataJobReq.STATUS_PROGRESS)
                .eq(DataJobReqDO::getJobVersion, reqDO.getJobVersion())
                .eq(DataJobReqDO::getJobCount, reqDO.getJobCount())
                .eq(DataJobReqDO::getStatus, reqDO.getStatus())
                .eq(DataJobReqDO::getId, reqDO.getId())
                .update();
        if (!b1) {
            throw new MybatisPlusException("updateReqJobDispatch更新失败,前置状态已被更改");
        }
        dataJobRepository.saveBatch(jobDOList);
        reqDO.setJobVersion(newJobVersion);
        reqDO.setJobCount(newJobCount);
        reqDO.setStatus(BizConstant.DataJobReq.STATUS_PROGRESS);
    }

    @Transactional(rollbackFor = Exception.class)
    @Override
    public void updateReqJobWait(DataJobReqDO reqDO, Runnable runnable) {
        Assert.isTrue(BizConstant.DataJobReq.STATUS_INIT == reqDO.getStatus(),
                "作业需求非初始状态,状态超出预期");
        boolean b1 = this.lambdaUpdate()
                .set(DataJobReqDO::getStatus, BizConstant.DataJobReq.STATUS_WAIT)
                .eq(DataJobReqDO::getStatus, reqDO.getStatus())
                .eq(DataJobReqDO::getId, reqDO.getId())
                .update();
        if (!b1) {
            throw new MybatisPlusException("updateReqJobWait更新失败,状态已更改");
        }
        reqDO.setStatus(BizConstant.DataJobReq.STATUS_WAIT);
        runnable.run();
    }

    @Transactional(rollbackFor = Exception.class)
    @Override
    public void updateReqJobUnknown(DataJobReqDO reqDO, String code, String msg) {
        Assert.isTrue(BizConstant.DataJobReq.STATUS_INIT == reqDO.getStatus() ||
                        BizConstant.DataJobReq.STATUS_WAIT == reqDO.getStatus() ||
                        BizConstant.DataJobReq.STATUS_PROGRESS == reqDO.getStatus() ||
                        BizConstant.DataJobReq.STATUS_FAIL == reqDO.getStatus() ||
                        BizConstant.DataJobReq.STATUS_UNKNOWN == reqDO.getStatus(),
                "操作作业需求未知状态,初始状态超出预期,作业需求状态更新失败");
        boolean updated = this.lambdaUpdate()
                .set(DataJobReqDO::getStatus, BizConstant.DataJobReq.STATUS_UNKNOWN)
                .set(DataJobReqDO::getCauseCode, code)
                .set(DataJobReqDO::getCauseMsg, msg)
                .eq(DataJobReqDO::getStatus, reqDO.getStatus())
                .eq(DataJobReqDO::getId, reqDO.getId())
                .update();
        if (!updated) {
            throw new MybatisPlusException("updateReqJobUnknown更新失败,状态已更改");
        }
        reqDO.setStatus(BizConstant.DataJobReq.STATUS_UNKNOWN);
        reqDO.setCauseCode(code);
        reqDO.setCauseMsg(msg);
    }

    @Transactional(rollbackFor = Exception.class)
    @Override
    public void syncUpdateReqJobOver(DataJobReqDO reqDO, Runnable runnable) {
        Assert.isTrue(BizConstant.DataJobReq.STATUS_PROGRESS == reqDO.getStatus() ||
                        BizConstant.DataJobReq.STATUS_WAIT == reqDO.getStatus() ||
                        BizConstant.DataJobReq.STATUS_UNKNOWN == reqDO.getStatus(),
                "作业需求非处理中,前置状态已被更改");
        List<DataJobDO> finishedJobs = dataJobRepository.lambdaQuery()
                .eq(DataJobDO::getReqJobRowId, reqDO.getId())
                .in(DataJobDO::getStatus, BizConstant.DataJob.STATUS_SUCCESS, BizConstant.DataJob.STATUS_FAIL, BizConstant.DataJob.STATUS_CANCEL)
                .list();
        if (finishedJobs.size() < reqDO.getJobCount()) {
            return;
        }
        boolean hasSuccess = false, hasFail = false;
        for (DataJobDO job : finishedJobs) {
            if (BizConstant.DataJob.STATUS_CANCEL == job.getStatus()) continue;
            if (BizConstant.DataJob.STATUS_SUCCESS == job.getStatus()) hasSuccess = true;
            else hasFail = true;
        }
        int reqStatus;
        if (hasFail && !hasSuccess) reqStatus = BizConstant.DataJobReq.STATUS_FAIL;
        else if (hasSuccess && !hasFail) reqStatus = BizConstant.DataJobReq.STATUS_FINISH;
        else reqStatus = BizConstant.DataJobReq.STATUS_PART_SUCCESS;

        boolean b1 = this.lambdaUpdate()
                .set(DataJobReqDO::getStatus, reqStatus)
                .eq(DataJobReqDO::getStatus, reqDO.getStatus())
                .eq(DataJobReqDO::getId, reqDO.getId())
                .update();
        if (!b1) {
            throw new MybatisPlusException("syncUpdateReqJobOver更新失败,状态已更改");
        }
        try { runnable.run(); } catch (Exception e) { log.error("syncUpdateReqJobOver runnable error", e); }
    }

    @Transactional(rollbackFor = Exception.class)
    @Override
    public void syncUpdateReqJobOver(DataJobReqDO reqDO, int reqStatus, Runnable runnable) {
        boolean updated = this.lambdaUpdate()
                .set(DataJobReqDO::getStatus, reqStatus)
                .ne(DataJobReqDO::getStatus, BizConstant.DataJobReq.STATUS_CANCEL)
                .eq(DataJobReqDO::getId, reqDO.getId())
                .update();
        if (!updated) {
            throw new MybatisPlusException("syncUpdateReqJobOver更新失败,状态已更改或已取消");
        }
        reqDO.setStatus(reqStatus);
        try { runnable.run(); } catch (Exception e) { log.error("syncUpdateReqJobOver runnable error", e); }
    }

    @Override
    public int cancelTerminalReqsByPrefix(String reqJobIdPrefix, String causeCode, String causeMsg) {
        boolean updated = this.lambdaUpdate()
                .set(DataJobReqDO::getStatus, BizConstant.DataJobReq.STATUS_CANCEL)
                .set(DataJobReqDO::getCauseCode, causeCode)
                .set(DataJobReqDO::getCauseMsg, causeMsg)
                .likeRight(DataJobReqDO::getReqJobId, reqJobIdPrefix)
                .in(DataJobReqDO::getStatus,
                        BizConstant.DataJobReq.STATUS_FINISH,
                        BizConstant.DataJobReq.STATUS_PART_SUCCESS,
                        BizConstant.DataJobReq.STATUS_FAIL)
                .update();
        return updated ? 1 : 0;
    }

    @Override
    public int cancelUnfinishedReqsByReqJobId(String reqJobId, String causeCode, String causeMsg) {
        LambdaUpdateWrapper<DataJobReqDO> wrapper = new LambdaUpdateWrapper<DataJobReqDO>()
                .set(DataJobReqDO::getStatus, BizConstant.DataJobReq.STATUS_CANCEL)
                .set(DataJobReqDO::getCauseCode, causeCode)
                .set(DataJobReqDO::getCauseMsg, causeMsg)
                .eq(DataJobReqDO::getReqJobId, reqJobId)
                .in(DataJobReqDO::getStatus,
                        BizConstant.DataJobReq.STATUS_INIT,
                        BizConstant.DataJobReq.STATUS_WAIT,
                        BizConstant.DataJobReq.STATUS_PROGRESS,
                        BizConstant.DataJobReq.STATUS_FAIL,
                        BizConstant.DataJobReq.STATUS_UNKNOWN);
        return baseMapper.update(null, wrapper);
    }
}
