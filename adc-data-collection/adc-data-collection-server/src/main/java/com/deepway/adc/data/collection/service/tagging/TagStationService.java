package com.deepway.adc.data.collection.service.tagging;

import com.deepway.adc.data.collection.api.tagging.dto.TagStationClockRespDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationDeleteRecordReqDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationLoginReqDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationLoginRespDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationManualRecordReqDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationOpenTaskReqDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationOpenTaskRespDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationPanelRespDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationRecordRespDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationStartReqDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationStartRespDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationStopReqDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationSubmitReqDTO;
import com.deepway.adc.data.collection.api.tagging.dto.TagStationSubmitRespDTO;

import java.util.List;

/**
 * 外网打标台 Service。以 stationToken 为会话主线，串起登录 → 选车开作业 → 面板打点 → 提交的全流程。
 *
 * <p>会话只存 Redis（TTL 8 小时，滑动续期），不落库；打点并发正确性由 Redis HSETNX 与 SETNX 幂等键承担。
 * 所有操作凭 token 认作业，不接受前端直接指定 taskId，避免外网越权。入参出参用 api 模块 DTO，与 RPC 契约同源。</p>
 */
public interface TagStationService {

    /** 登录：校验访问码与计划，签发 stationToken。 */
    TagStationLoginRespDTO login(TagStationLoginReqDTO reqDTO);

    /** 打开（复用或新建）作业，并把作业绑定到会话。 */
    TagStationOpenTaskRespDTO openTask(TagStationOpenTaskReqDTO reqDTO);

    /** 拉取面板：计划明细按目录分组的可点击按钮。 */
    TagStationPanelRespDTO panel(String stationToken);

    /** 服务端时钟，供前端校准时钟偏移。 */
    TagStationClockRespDTO clock(String stationToken);

    /** 开始打点：HSETNX 抢占，服务端盖章开始时刻。 */
    TagStationStartRespDTO start(TagStationStartReqDTO reqDTO);

    /** 停止打点：结算一条实时记录。 */
    TagStationRecordRespDTO stop(TagStationStopReqDTO reqDTO);

    /** 手工补录：显式起止结算一条补录记录。 */
    TagStationRecordRespDTO addManualRecord(TagStationManualRecordReqDTO reqDTO);

    /** 当前作业的记录列表。 */
    List<TagStationRecordRespDTO> recordList(String stationToken);

    /** 删除记录：逻辑删除本作业的一条记录，已筛选的记录不允许删。 */
    Boolean deleteRecord(TagStationDeleteRecordReqDTO reqDTO);

    /** 提交作业：废弃未结束的打点后置为已提交。 */
    TagStationSubmitRespDTO submit(TagStationSubmitReqDTO reqDTO);

    /** 登出：删除会话与进行中打点态。 */
    void logout(String stationToken);
}
