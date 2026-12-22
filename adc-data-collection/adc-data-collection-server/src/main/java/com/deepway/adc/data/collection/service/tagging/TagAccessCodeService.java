package com.deepway.adc.data.collection.service.tagging;

import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagAccessCodePageReqVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagAccessCodeRespVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagAccessCodeSaveReqVO;
import com.deepway.adc.framework.common.pojo.PageResult;

/**
 * 人员访问码 Service（管理端）。访问码是人员级凭证，不绑定计划，一条码可访问多个计划。
 */
public interface TagAccessCodeService {

    /** 创建访问码，accessCode 不传时系统生成 8 位码，返回访问码ID。 */
    Long createAccessCode(TagAccessCodeSaveReqVO reqVO);

    /** 修改访问码（打标人员、过期时间、备注）。 */
    void updateAccessCode(TagAccessCodeSaveReqVO reqVO);

    /** 停用访问码，停用后不可登录。 */
    void disableAccessCode(Long id);

    /** 分页查询访问码。 */
    PageResult<TagAccessCodeRespVO> getAccessCodePage(TagAccessCodePageReqVO reqVO);
}
