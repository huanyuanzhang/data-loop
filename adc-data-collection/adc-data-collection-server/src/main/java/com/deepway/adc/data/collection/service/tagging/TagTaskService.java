package com.deepway.adc.data.collection.service.tagging;

import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagTaskPageReqVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagTaskRespVO;
import com.deepway.adc.framework.common.pojo.PageResult;

import java.time.LocalDate;

/**
 * 打标作业 Service。作业是「一辆车 + 一个业务日期 + 一名打标人员」的执行上下文，
 * 由打标台 open-task 按需创建，管理端可分页查看与作废。
 */
public interface TagTaskService {

    /**
     * 打开（复用或新建）作业，供打标台 open-task 调用。
     *
     * <p>同计划 + 同车 + 同业务日期只保留一个进行中作业：同访问码复用，异访问码互斥。</p>
     *
     * @return 作业ID
     */
    Long openTask(Long planId, String vehicleNo, String tagger, Long accessCodeId, LocalDate bizDate);

    /** 分页查询作业（管理端 P2）。 */
    PageResult<TagTaskRespVO> getTaskPage(TagTaskPageReqVO reqVO);

    /** 作废作业，作废后链接失效、不可再打点。 */
    void invalidateTask(Long id);
}
