package com.deepway.adc.datamini.service;

import com.deepway.adc.datamini.controller.vo.tag.TagModifyConfirmBatchRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagModifyPageReqVO;
import com.deepway.adc.datamini.controller.vo.tag.TagModifyRecordRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagModifySubmitReqVO;
import com.deepway.adc.framework.common.pojo.PageResult;

import java.util.List;

/**
 * 标签修改记录 Service（提交-确认两段式）。
 *
 * <p>提交落库（SUBMITTED）、分页查询、确认写回结果表（CONFIRMED）；撤销为后续阶段。</p>
 */
public interface TagModifyRecordService {

    /**
     * 批量提交标签修改：单事务逐条校验写入，任一失败整批回滚。
     *
     * <p>流程：基础校验 → 标签定义校验 → 批内同值重叠区间合并
     * → 结果表查重（完全相同报「数据已经存在」）
     * → 在途待确认记录重叠判定（0 条新建 / 1 条合并更新 / ≥2 条拒绝）→ 落库。
     * 返回合并后的最终记录列表（条数可能少于提交数）。</p>
     */
    List<TagModifyRecordRespVO> submitBatch(TagModifySubmitReqVO tagModifySubmitReqVO);

    /** 分页查询修改记录，待确认列表与修改历史共用，按创建时间倒序。 */
    PageResult<TagModifyRecordRespVO> getModifyRecordPage(TagModifyPageReqVO tagModifyPageReqVO);

    /**
     * 确认单条修改记录：待确认（SUBMITTED）写回结果表后置已生效（CONFIRMED）。
     *
     * <p>单事务：咨询锁 → 行锁重读复查状态（并发重复确认幂等拒绝）→ 分区窗口定位原行
     * + 一致性校验 + 快照 → 物理删旧 → 纯插入新行（CREATE 不删、DELETE 不插）→ 置态。
     * 原行已被自动流程改动时抛冲突错误码，记录保持待确认。</p>
     */
    TagModifyRecordRespVO confirmRecord(Long id);

    /**
     * 批量确认（全部确认）：逐条独立事务，一条失败不阻塞其余，返回成功/失败明细。
     *
     * <p>入参去重后按 id 升序处理；调用方须传入该 clip 全部待确认 id（非仅当前页）。</p>
     */
    TagModifyConfirmBatchRespVO confirmBatch(List<Long> ids);
}
