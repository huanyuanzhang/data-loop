package com.deepway.adc.datamini.service;

import com.deepway.adc.datamini.controller.vo.mining.MiningTaskClipPageRespVO;
import com.deepway.adc.datamini.controller.vo.mining.MiningTaskCreateReqVO;
import com.deepway.adc.datamini.controller.vo.mining.MiningTaskDetailRespVO;
import com.deepway.adc.datamini.controller.vo.mining.MiningTaskLatestRoundRespVO;
import com.deepway.adc.datamini.controller.vo.mining.MiningTaskListRespVO;
import com.deepway.adc.datamini.controller.vo.mining.MiningTaskRespVO;

/**
 * 挖掘任务服务（创建 / 详情 / 列表）
 */
public interface MiningTaskService {

    /**
     * 创建挖掘任务（4.1）：结构校验 + C4 确定性预检（dt 可派生、形态可执行）→ 落库 PENDING
     * <p>失败：30003（缺 collectTime）/ 30004（形态拒绝）/ 30006（采集时间配置非法）
     */
    MiningTaskDetailRespVO createTask(MiningTaskCreateReqVO request);

    /**
     * 任务详情（6.4）：全字段 + 快照原样回显 + 最近 N 轮历史
     * <p>失败：30002（任务不存在）
     */
    MiningTaskDetailRespVO getTaskDetail(Long id);

    /**
     * 任务分页列表（6.5）：status 为逗号分隔的状态多值串，非法值过滤后参与查询；
     * 支持名称/编号模糊搜索、creator 精确过滤
     */
    MiningTaskListRespVO pageTasks(String status, String keyword, String creator, int pageNum, int pageSize);

    /**
     * 重跑任务（4.4 / 6.2）：CAS（SUCCESS/FAILED → PENDING，轮次 +1，清零派发失败计数）
     * <p>失败：30001（排队中/执行中）/ 30002（任务不存在）
     */
    MiningTaskRespVO rerun(Long id);

    /**
     * 轮次信息（4.5 / 6.3）：roundNo 可选，不传按最新轮次（total_rounds）查；
     * 传则查指定轮次，须在 1~total_rounds 范围内；轮次行未创建时 latestRound 为 null
     * <p>失败：30002（任务不存在）/ 30005（roundNo 超范围）
     */
    MiningTaskLatestRoundRespVO getLatestRound(Long id, Integer roundNo);

    /**
     * 任务结果 clipNo 分页（6.6）：roundNo 可选——传则返回「截止该轮次的累计去重全量」
     * （round_no &lt;= roundNo，round_no 记 clip 首次命中轮次，配合 (task_id, clip_no) 唯一索引即去重并集），
     * 不传则为任务全量去重并集。
     * <p>响应回显 roundNo 与 roundStatus（含 NOT_STARTED），供调用方判断该轮次能否稳定分页。
     * <p>失败：30002（任务不存在）/ 30005（roundNo 超范围）
     */
    MiningTaskClipPageRespVO pageClips(Long id, Integer roundNo, int pageNum, int pageSize);
}
