package com.deepway.adc.data.management.service.datajob.model;

import com.deepway.adc.data.management.service.datajob.constant.BizConstant;
import com.deepway.adc.data.management.service.datajob.entity.DataJobDO;
import com.deepway.adc.data.management.service.datajob.entity.DataJobReqDO;
import com.deepway.adc.data.management.service.datajob.enums.ReqJobOrigin;

import java.util.Date;

/**
 * 作业状态关注消息工厂
 */
public class JobStatusFollowFactory {

    public static final String Watch_Dispatch = "watch_dispatch";
    public static final String Watch_Dispatch_Trigger = "watch_dispatch_trigger";
    public static final String Watch_Job_Scene_Status = "watch_job_scene_status";
    public static final String Watch_Req_Job_Status_Notice = "watch_req_job_status_notice";

    public static MqJobStatusFollowMessage buildFollowDispatch(DataJobReqDO jobReqDO) {
        MqJobStatusFollowMessage msg = new MqJobStatusFollowMessage(new Date());
        // 根据 reqJobOrigin 选择不同的 follow 类型
        String followType = ReqJobOrigin.Trigger.getCode().equals(jobReqDO.getReqJobOrigin())
                ? Watch_Dispatch_Trigger
                : Watch_Dispatch;
        msg.setFollowType(followType);
        msg.setReqJobId(jobReqDO.getReqJobId());
        msg.setReqJobRowId(jobReqDO.getId());
        msg.setReqStatus(jobReqDO.getStatus());
        msg.setLookStatus(BizConstant.DataJobReq.STATUS_WAIT);
        return msg;
    }

    public static MqJobStatusFollowMessage buildFollowJobStatus(DataJobDO dataJobDO) {
        MqJobStatusFollowMessage msg = new MqJobStatusFollowMessage(new Date());
        msg.setFollowType(Watch_Job_Scene_Status);
        msg.setReqJobId(dataJobDO.getReqJobId());
        msg.setReqJobRowId(dataJobDO.getReqJobRowId());
        msg.setReqStatus(BizConstant.DataJobReq.STATUS_PROGRESS);
        msg.setJobId(dataJobDO.getId());
        msg.setStatus(BizConstant.DataJob.STATUS_PROGRESS);
        msg.setSceneDataStatus(BizConstant.DataJob.Scene_Status_INIT);
        msg.setLookStatus(BizConstant.DataJob.Scene_status_SLICE);
        return msg;
    }

    public static MqJobStatusFollowMessage buildFollowReqJobStatusNotice(DataJobReqDO jobReqDO) {
        MqJobStatusFollowMessage msg = new MqJobStatusFollowMessage(new Date());
        msg.setFollowType(Watch_Req_Job_Status_Notice);
        msg.setReqJobId(jobReqDO.getReqJobId());
        msg.setReqJobRowId(jobReqDO.getId());
        msg.setReqStatus(jobReqDO.getStatus());
        return msg;
    }
}
