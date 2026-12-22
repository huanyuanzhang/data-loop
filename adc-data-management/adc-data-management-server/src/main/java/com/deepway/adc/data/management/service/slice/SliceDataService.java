package com.deepway.adc.data.management.service.slice;

import com.deepway.adc.data.management.controller.admin.slice.vo.SliceDataPageReqVO;
import com.deepway.adc.data.management.controller.admin.slice.vo.SliceDataRespVO;
import com.deepway.adc.data.management.controller.admin.vo.ClipRetryResultRespVO;
import com.deepway.adc.data.management.dal.dataobject.slice.SliceDataDO;
import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.common.pojo.PageResult;
import jakarta.validation.Valid;
import org.springframework.retry.annotation.Backoff;
import org.springframework.retry.annotation.Retryable;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 切片数据 Service
 */
public interface SliceDataService {

    List<SliceDataDO> createSliceDataBatch(List<SliceDataDO> sliceDataList);

    PageResult<SliceDataRespVO> getSliceDataPage(SliceDataPageReqVO reqVO);

    SliceDataDO updateUnzipFile(String filePath, String unzipPath, Long fileSize);

    SliceDataDO createSliceDataIfAbsentWithMq(SliceDataDO sliceData);

    /**
     * 根据切片编号查询切片数据
     * @param sliceDataNo 切片编号
     * @return 切片数据
     */
    SliceDataDO getBySliceDataNo(String sliceDataNo);

    /**
     * 按切片编号更新状态（切clip回调成功/失败时由 cut_source_id 定位）
     *
     * @param sliceDataNo  切片编号
     * @param status       目标状态
     * @param errorMessage 失败原因，成功时传 null 置空
     * @return 影响行数
     */
    int updateStatusBySliceDataNo(String sliceDataNo, String status, String errorMessage);

    CommonResult<List<SliceDataRespVO>> getSliceData(@Valid SliceDataPageReqVO reqVO);

    /**
     * 触发切Clip流水线（仅PingCode来源且module为alg的切片）。
     * 异常时由 @Retryable 自动重试 3 次（2s/5s/12.5s 退避），重试耗尽走 @Recover 仅告警
     * 并返回 false，状态保持 created 由 ClipPipelineRecoveryJob 兜底扫描重触发；触发成功置 clip_triggered。
     *
     * @param sliceData 切片数据
     * @return 是否触发成功（L2 跳过/流水线未配置视为成功，不参与兜底）
     */
    @Retryable(retryFor = Exception.class, maxAttempts = 3, backoff = @Backoff(delay = 2000L, multiplier = 2.5D),
            recover = "triggerClipPipelineRecover")
    boolean triggerClipPipeline(SliceDataDO sliceData);

    /**
     * 临时方法：批量触发指定创建时间区间内的 alg 模块切片的 clip 切分流水线
     *
     * @param createTimeAfter  创建时间下限
     * @param createTimeBefore 创建时间上限
     * @return 触发数量
     */
    int triggerClipPipelineForAlgSince(LocalDateTime createTimeAfter, LocalDateTime createTimeBefore);

    /**
     * 人工重试切clip（页面勾选触发）：仅 clip_failed 状态允许重试，
     * 触发前 CAS 占位为 clip_triggered 防并发重复触发，触发失败回退为 clip_failed。
     *
     * @param sliceDataNos 切片编号列表（上限 100）
     * @return 逐条处理明细
     */
    ClipRetryResultRespVO retryClipPipeline(List<String> sliceDataNos);
}
