package com.deepway.adc.datamini.service;

import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.datamini.controller.vo.tag.TagVersionDetailRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagVersionPageReqVO;
import com.deepway.adc.datamini.controller.vo.tag.TagVersionRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagVersionReviewReqVO;
import com.deepway.adc.datamini.controller.vo.tag.TagVersionRollbackReqVO;

/**
 * 标签树版本 Service，负责版本状态流转、发布投影和历史快照查询。
 */
public interface TagVersionService {

    /** 将草稿版本提交审核。 */
    void submitReview(String tagTreeVersionCode);

    /** 审核草稿版本的发布申请。 */
    void reviewVersion(TagVersionReviewReqVO tagVersionReviewReqVO);

    /** 废弃草稿版本。 */
    void abandonVersion(String tagTreeVersionCode);

    /** 基于驳回或废弃版本的历史快照创建新的回滚草稿。 */
    TagVersionRespVO rollback(TagVersionRollbackReqVO tagVersionRollbackReqVO);

    /** 按全局唯一版本编码查询版本详情和相对当前上线版本的发布差异。 */
    TagVersionDetailRespVO getVersionDetail(String tagTreeVersionCode);

    /** 按版本号、名称和状态分页查询版本元数据。 */
    PageResult<TagVersionRespVO> getVersionPage(TagVersionPageReqVO tagVersionPageReqVO);

}
