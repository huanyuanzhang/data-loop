package com.deepway.adc.data.management.service.dataset;

import cn.hutool.core.util.StrUtil;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetDO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetVersionDO;
import com.deepway.adc.data.management.dal.mysql.dataset.DatasetItemMapper;
import com.deepway.adc.data.management.dal.mysql.dataset.DatasetMapper;
import com.deepway.adc.data.management.dal.mysql.dataset.DatasetVersionMapper;
import com.deepway.adc.data.management.enums.dataset.DatasetUsageTypeEnum;
import com.deepway.adc.data.management.enums.dataset.DatasetVersionPreheatStatusEnum;
import com.deepway.adc.data.management.framework.rpc.simulation.SimPreheatFeignClient;
import com.deepway.adc.data.management.framework.rpc.simulation.SimPreheatResult;
import com.deepway.adc.data.management.framework.rpc.simulation.SimPreheatStatusResp;
import com.deepway.adc.data.management.framework.rpc.simulation.SimPreheatTriggerReq;
import com.deepway.adc.framework.tenant.core.context.TenantContextHolder;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Service;

import java.util.concurrent.Executor;

import static com.deepway.adc.data.management.enums.ErrorCodeConstants.VERSION_NOT_EXISTS;
import static com.deepway.adc.data.management.enums.ErrorCodeConstants.VERSION_PREHEAT_NOT_SIMULATION;
import static com.deepway.adc.data.management.enums.ErrorCodeConstants.VERSION_PREHEAT_STATUS_NOT_TRIGGERABLE;
import static com.deepway.adc.data.management.enums.ErrorCodeConstants.VERSION_PREHEAT_TRIGGER_FAILED;
import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;

/**
 * 数据集版本预热 Service 实现
 */
@Service
@Slf4j
public class DatasetPreheatServiceImpl implements DatasetPreheatService {

    private final DatasetVersionMapper datasetVersionMapper;
    private final DatasetMapper datasetMapper;
    private final DatasetItemMapper datasetItemMapper;
    private final SimPreheatFeignClient simPreheatFeignClient;
    private final Executor simPreheatExecutor;

    public DatasetPreheatServiceImpl(DatasetVersionMapper datasetVersionMapper,
                                     DatasetMapper datasetMapper,
                                     DatasetItemMapper datasetItemMapper,
                                     SimPreheatFeignClient simPreheatFeignClient,
                                     @Qualifier("simPreheatExecutor") Executor simPreheatExecutor) {
        this.datasetVersionMapper = datasetVersionMapper;
        this.datasetMapper = datasetMapper;
        this.datasetItemMapper = datasetItemMapper;
        this.simPreheatFeignClient = simPreheatFeignClient;
        this.simPreheatExecutor = simPreheatExecutor;
    }

    @Override
    public void triggerPreheatAsync(DatasetVersionDO version, String datasetNo) {
        Long versionId = version.getId();
        Long tenantId = version.getTenantId();
        // 先置 PENDING，调用失败置 FAILED，避免发布后状态空窗
        updatePreheat(versionId, DatasetVersionPreheatStatusEnum.PENDING.getStatus());
        simPreheatExecutor.execute(() -> {
            try {
                TenantContextHolder.setTenantId(tenantId);
                doTriggerPreheat(version, datasetNo);
            } catch (Exception e) {
                // 失败已在 doTriggerPreheat 中回写 FAILED 并记录日志，发布流程不受影响
            } finally {
                TenantContextHolder.clear();
            }
        });
    }

    @Override
    public void triggerPreheatByVersionId(Long versionId) {
        DatasetVersionDO version = datasetVersionMapper.selectById(versionId);
        if (version == null) {
            throw exception(VERSION_NOT_EXISTS, versionId);
        }
        String preheatStatus = version.getPreheatStatus();
        if (!DatasetVersionPreheatStatusEnum.FAILED.getStatus().equals(preheatStatus)
                && !DatasetVersionPreheatStatusEnum.CANCELLED.getStatus().equals(preheatStatus)) {
            throw exception(VERSION_PREHEAT_STATUS_NOT_TRIGGERABLE, preheatStatus);
        }
        DatasetDO dataset = datasetMapper.selectById(version.getDatasetId());
        if (dataset == null
                || !DatasetUsageTypeEnum.SIMULATION.getType().equalsIgnoreCase(dataset.getUsageType())) {
            throw exception(VERSION_PREHEAT_NOT_SIMULATION, dataset == null ? null : dataset.getUsageType());
        }
        doTriggerPreheat(version, dataset.getDatasetNo());
    }

    /**
     * 同步调用仿真平台触发预热，成功回写返回状态，失败回写 FAILED 并抛出异常
     */
    private void doTriggerPreheat(DatasetVersionDO version, String datasetNo) {
        Long versionId = version.getId();
        try {
            SimPreheatTriggerReq req = new SimPreheatTriggerReq();
            req.setDatasetNo(datasetNo);
            req.setVersionNo(version.getVersionNo());
            SimPreheatResult<SimPreheatStatusResp> resp = simPreheatFeignClient.preheatDataset(req);
            if (resp == null || !resp.isOk()) {
                throw new IllegalStateException("仿真平台预热接口返回失败: "
                        + (resp == null ? "空响应" : resp.getCode() + " " + resp.getMessage()));
            }
            SimPreheatStatusResp data = resp.getData();
            String status = data == null || StrUtil.isBlank(data.getStatus())
                    ? DatasetVersionPreheatStatusEnum.PENDING.getStatus() : data.getStatus();
            updatePreheat(versionId, status);
            // 同步初始化版本条目级预热状态，明细状态由 DatasetPreheatStatusSyncJob 回写
            try {
                datasetItemMapper.updatePreheatStatusByVersionId(versionId,
                        DatasetVersionPreheatStatusEnum.PENDING.getStatus());
            } catch (Exception itemEx) {
                log.error("[triggerPreheat][初始化条目预热状态失败,等待同步任务覆盖, versionId:{}]", versionId, itemEx);
            }
            log.info("[triggerPreheat][预热触发成功, datasetNo:{}, versionNo:{}, jobId:{}, total:{}, status:{}]",
                    datasetNo, version.getVersionNo(),
                    data == null ? null : data.getJobId(), data == null ? null : data.getTotal(), status);
        } catch (Exception e) {
            log.error("[triggerPreheat][预热触发失败, datasetNo:{}, versionNo:{}]", datasetNo, version.getVersionNo(), e);
            updatePreheat(versionId, DatasetVersionPreheatStatusEnum.FAILED.getStatus());
            throw exception(VERSION_PREHEAT_TRIGGER_FAILED, e.getMessage());
        }
    }

    private void updatePreheat(Long versionId, String preheatStatus) {
        try {
            DatasetVersionDO update = new DatasetVersionDO();
            update.setId(versionId);
            update.setPreheatStatus(preheatStatus);
            datasetVersionMapper.updateById(update);
        } catch (Exception e) {
            log.error("[updatePreheat][回写预热状态失败, versionId:{}, preheatStatus:{}]", versionId, preheatStatus, e);
        }
    }
}
