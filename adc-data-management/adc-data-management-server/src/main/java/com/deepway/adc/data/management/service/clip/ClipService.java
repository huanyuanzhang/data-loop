package com.deepway.adc.data.management.service.clip;

import com.deepway.adc.data.management.controller.admin.clip.vo.ClipAnnotationCallbackReqVO;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipArtifactGroupRespVO;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipBySourceRefRespVO;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipGtRevokeReqVO;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipPageReqVO;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipLabelStatusDeleteReqVO;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipSearchExportReqVO;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipSearchExportPageRespVO;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipSearchExportRespVO;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipRespVO;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipStatisticsRespVO;
import com.deepway.adc.data.management.dal.dataobject.clip.ClipDO;
import com.deepway.adc.framework.common.pojo.PageResult;
import org.springframework.retry.annotation.Backoff;
import org.springframework.retry.annotation.Retryable;

import java.util.List;
import java.util.Map;

/**
 * Clip Service
 */
public interface ClipService {

    /**
     * 根据业务编号查询Clip
     */
    ClipDO getByClipNo(String clipNo);

    /**
     * 插入Clip记录
     */
    int createClip(ClipDO clipDO);

    /**
     * 根据ID更新Clip
     */
    int updateClipById(ClipDO clipDO);

    /**
     * Clip 统计卡片数据
     */
    ClipStatisticsRespVO getStatistics();

    /**
     * Clip 分页列表
     */
    PageResult<ClipRespVO> getClipPage(ClipPageReqVO reqVO);

    /**
     * 数据挖掘页面查询条件导出 Clip 清单：仅覆盖非标签查询条件，剔除 raw_segment 为 db3 的 Clip，
     * 输出 clip_no / ebag_bos_path（raw_segment 路径）/ gt_bos_path（clip_path 拼接 gt 目录，无 GT 产物时为空）/
     * gt_task_type（全部 GT 产物名称，无 GT 产物时为空数组）
     */
    List<ClipSearchExportRespVO> exportSearchClips(ClipSearchExportReqVO reqVO);

    /**
     * 按数据挖掘查询条件游标分批导出 Clip 清单（仿真导出）：id 游标无状态推进，
     * 每批独立查询产物并剔除 raw_segment 为 db3 的 Clip，控制单次堆内存避免 OOM
     */
    ClipSearchExportPageRespVO exportSearchClipsPage(ClipSearchExportReqVO reqVO);

    /**
     * 批量删除 Clip label_status 中的指定任务类型键：按 clipNo 定位、分批提交（单批 100），
     * 数据库端 `-` 原子删除，键不存在的行不更新；返回实际删除键的 Clip 行数
     */
    int deleteLabelStatusKey(ClipLabelStatusDeleteReqVO reqVO);

    /**
     * 撤销单个 Clip 指定 GT 版本交付：按 clipNo + taskType + gtVersion 在内存中匹配当前可用的 GT 产物，
     * 命中后置为 DEPRECATED 并删除 label_status 中对应 {taskType} 明细；版本不匹配或产物已非可用时跳过，幂等。
     * 返回实际撤销（置为 DEPRECATED）的 GT 产物数量。
     */
    int revokeGtArtifact(ClipGtRevokeReqVO reqVO);

    /**
     * 按 PingCode ID 批量查询 Clip 列表（source_type = PINGCODE），单次最多 1000 个
     */
    List<ClipBySourceRefRespVO> getClipListByPingCodeNos(List<String> pingCodeNoList);

    /**
     * 查询 Clip 产物清单（按类型分组）
     */
    List<ClipArtifactGroupRespVO> getClipArtifacts(Long clipId);

    /**
     * 标注回传（批量）：逐条独立合并更新 Clip 的 labelStatus（{"taskType": {"status": x}} JSONB，
     * jsonb_set 原子合并，保留明细其他键），单项校验失败/异常跳过并记日志，不影响同批其他项；
     * 已验收（labelStatus=2）项发送 MQ 异步执行 GT 产物登记
     */
    void annotationCallback(List<ClipAnnotationCallbackReqVO> reqVOs);

    /**
     * 已验收回传异步任务：将 gtPath 下的 GT JSON 拷贝到 clip_path/gt/{taskType}/{gtVersion}/ 层级，
     * 并登记 gt 产物（type=gt、name={taskType}、producerVersion={gtVersion}）
     */
    void copyGtArtifacts(String clipNo, String taskType, String gtVersion, String gtPath);

    /**
     * 已验收回传异步任务（仅登记）：GT 已按 clip_path/gt/{taskType}/{gtVersion}/ 规则放置（不拷贝），
     * 仅列举该目录登记 gt 产物（type=gt、name={taskType}、producerVersion={gtVersion}）
     */
    void registerGtArtifacts(String clipNo, String taskType, String gtVersion, String gtPath);

    /**
     * GT 验收导出回写：将导出路径（gtPath）与交付日期（deliveryDate）合并到 clip.label_status 的
     * {taskType} 明细（明细不存在时创建），单项失败跳过并记日志，不影响同批其他项
     */
    void updateGtExportInfo(String taskType, Map<String, String> gtPathByClipNo,
                            Map<String, String> deliveryDateByClipNo, Map<String, String> gtUsageByClipNo);

    /**
     * 触发 Clip 标准化流水线，成功后更新 clip 状态为 STANDARDIZING（租户取 clip.tenantId）。
     * 异常时由 @Retryable 自动重试 3 次（2s/5s/12.5s 退避），重试耗尽走 @Recover 返回 false，
     * 由 ClipStandardizeRecoveryJob 兜底扫描重触发；触发成功即视为成功（状态更新失败仅记日志，避免重试导致重复触发）。
     *
     * @return 是否触发成功
     */
    @Retryable(retryFor = Exception.class, maxAttempts = 3, backoff = @Backoff(delay = 2000L, multiplier = 2.5D),
            recover = "triggerStandardizeRecover")
    boolean triggerStandardize(ClipDO clip, String rawSegmentPath);

    /**
     * 触发 Clip 相机有损压缩流水线（标准化完成后调用，输入 clip_no/clip_path，租户取 clip.tenantId）。
     * 异常时由 @Retryable 自动重试 3 次（2s/5s/12.5s 退避），重试耗尽走 @Recover 返回 false；
     * 响应超时不重试（请求可能已到达流水线平台并成功触发，重试会重复触发），直接返回 false；
     * 触发失败不兜底、不影响标准化回调的主链路消费，产物由流水线平台自管不在 DM 侧登记。
     *
     * @return 是否触发成功
     */
    @Retryable(retryFor = Exception.class, maxAttempts = 3, backoff = @Backoff(delay = 2000L, multiplier = 2.5D),
            recover = "triggerCameraLossyRecover")
    boolean triggerCameraLossy(ClipDO clip);

}
