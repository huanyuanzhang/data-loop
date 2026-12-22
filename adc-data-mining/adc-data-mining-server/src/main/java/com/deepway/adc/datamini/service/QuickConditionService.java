package com.deepway.adc.datamini.service;

import com.deepway.adc.datamini.controller.vo.quickcondition.QuickConditionRespVO;
import com.deepway.adc.datamini.controller.vo.quickcondition.QuickConditionSaveReqVO;

import java.util.List;

/**
 * 快捷查询条件 Service（mining_quick_condition 落库）
 */
public interface QuickConditionService {

    /**
     * 列表查询：当前登录用户的全部 + 所有人共享的，按更新时间倒序，不分页
     */
    List<QuickConditionRespVO> listQuickConditions();

    /**
     * 新增快捷条件，用户 id 取自登录态，返回自增主键
     */
    Long createQuickCondition(QuickConditionSaveReqVO reqVO);

    /**
     * 按主键软删除，仅创建者可删；不存在抛 QUICK_CONDITION_NOT_FOUND，删他人抛 QUICK_CONDITION_DELETE_FORBIDDEN
     */
    void deleteQuickCondition(Long id);
}