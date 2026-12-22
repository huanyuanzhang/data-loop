package com.deepway.adc.data.collection.service.tagging;

import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagPlanDetailRespVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagPlanPageReqVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagPlanRespVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagPlanSaveReqVO;
import com.deepway.adc.framework.common.pojo.PageResult;

/**
 * 打标计划 Service（管理端 P1）。
 *
 * <p>计划是运营圈选标签值、车辆白名单、日期范围后生成的共享打标入口，拥有唯一 plan_no 链接令牌。
 * 明细按 (plan_id, tag_code, tag_value) 复活式维护，保证 plan_item_id 稳定、历史记录溯源不断链。</p>
 */
public interface TagPlanService {

    /** 创建计划，返回计划ID。 */
    Long createPlan(TagPlanSaveReqVO reqVO);

    /** 修改计划（含重新圈选明细，复活式覆盖）。 */
    void updatePlan(TagPlanSaveReqVO reqVO);

    /** 关闭计划，关闭后不可再建作业。 */
    void closePlan(Long id);

    /** 扫描并关闭已到期（dateTo 早于当天）的进行中计划，返回关闭数量。供定时任务调用。 */
    int closeExpiredPlans();

    /** 重置共享链接，生成新 plan_no 使旧 URL 失效，返回新 plan_no。 */
    String resetPlanLink(Long id);

    /** 分页查询计划。 */
    PageResult<TagPlanRespVO> getPlanPage(TagPlanPageReqVO reqVO);

    /** 查询计划详情（含全部明细）。 */
    TagPlanDetailRespVO getPlanDetail(Long id);
}
