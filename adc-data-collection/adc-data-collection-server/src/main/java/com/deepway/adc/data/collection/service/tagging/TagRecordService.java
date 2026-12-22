package com.deepway.adc.data.collection.service.tagging;

import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagRecordBatchActReqVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagRecordPageReqVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagRecordRespVO;
import com.deepway.adc.framework.common.pojo.PageResult;

/**
 * 打标记录 Service（管理端 P4）。记录是人工打标的核心事实表，状态变更不即时触发 CLIP 匹配。
 */
public interface TagRecordService {

    /** 富筛选分页查询打标记录。 */
    PageResult<TagRecordRespVO> getRecordPage(TagRecordPageReqVO reqVO);

    /** 批量确认 / 撤回 / 作废记录，返回实际改动行数。 */
    int batchAct(TagRecordBatchActReqVO reqVO);
}
