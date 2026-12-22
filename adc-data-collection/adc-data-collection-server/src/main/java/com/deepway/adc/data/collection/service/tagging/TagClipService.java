package com.deepway.adc.data.collection.service.tagging;

import com.deepway.adc.data.collection.service.dto.tagging.TagClipBatchMatchReqDTO;
import com.deepway.adc.data.collection.service.dto.tagging.TagClipBatchMatchRespDTO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagClipDetailRespVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagClipPageReqVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagClipRematchRespVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagClipRespVO;
import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagClipStatusCountRespVO;
import com.deepway.adc.framework.common.pojo.PageResult;

import java.util.List;

/**
 * CLIP 台账 Service。承接 CLIP 标准化回调消息的落库与匹配，并提供管理端台账查询与手动重匹配。
 *
 * <p>匹配只有两个触发：CLIP 新消息到来、运营手动重匹配，无补偿任务。结果写入 mining 走
 * 「先删后写」，以 entity_type=CLIP + entity_id=clip_id + source=DC_MANUAL 限定责任边界。</p>
 */
public interface TagClipService {

    /**
     * 处理一条 CLIP 标准化回调消息：解析 → 落台账（clip_id 幂等）→ 匹配 → 写结果 → 回填台账状态。
     *
     * <p>永久性错误（解析失败、字段冲突）落 FAILED 后正常返回，不触发 MQ 重试；
     * 瞬时性错误（RPC 失败）落 FAILED 后抛出，由消费者决定重试。</p>
     *
     * @param rawBody 原始消息体 JSON 全文
     */
    void handleClipCallback(String rawBody,String msgId);

    /** 分页查询 CLIP 台账。 */
    PageResult<TagClipRespVO> getClipPage(TagClipPageReqVO reqVO);

    /** 按同一组过滤条件统计四个匹配状态的数量。 */
    TagClipStatusCountRespVO getClipStatusCount(TagClipPageReqVO reqVO);

    /** 查询单个 CLIP 台账详情及最近匹配季度内的标签结果。 */
    TagClipDetailRespVO getClipDetail(Long id);

    /** 管理端手动重匹配，按台账ID批量「先删后写」，返回汇总结果。 */
    TagClipRematchRespVO rematch(List<Long> ids, String reason);

    /** 提交基于查询条件的异步批量重匹配。 */
    TagClipBatchMatchRespDTO submitBatchMatch(TagClipBatchMatchReqDTO reqDTO);

    /** 查询任务进度，支持跨实例读取。 */
    TagClipBatchMatchRespDTO getBatchMatchTask(String taskId);
}
