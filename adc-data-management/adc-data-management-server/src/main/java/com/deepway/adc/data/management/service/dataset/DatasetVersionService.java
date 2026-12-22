package com.deepway.adc.data.management.service.dataset;

import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetVersionCreateReqVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetVersionDiffRespVO;
import com.deepway.adc.data.management.controller.admin.dataset.vo.DatasetVersionRespVO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetVersionDO;
import com.deepway.adc.data.management.service.dataset.support.DatasetAssetWriter;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 数据集版本 Service
 */
public interface DatasetVersionService {

    /**
     * 根据数据集 ID 获取版本列表
     */
    List<DatasetVersionRespVO> listByDatasetId(Long datasetId);

    /**
     * 根据挖掘任务 ID 查询其绑定数据集的所有版本
     */
    List<DatasetVersionRespVO> listByMiningTaskId(Long miningTaskId);

    /**
     * 获取版本详情
     */
    DatasetVersionRespVO getVersion(Long versionId);

    /**
     * 创建版本（BUILDING），复制上一版本条目。已存在 BUILDING 版本时抛错（不幂等复用）
     */
    DatasetVersionDO createVersion(DatasetVersionCreateReqVO reqVO);

    /**
     * 获取或创建 BUILDING 版本：已存在 BUILDING 版本则复用（条目持续累积），否则新建并复制上一版本条目；
     * 供手动加入 clip 与挖掘同步场景使用（挖掘导入按 clipNo 去重，复制条目自动跳过，仅增量写入新 clip）
     */
    DatasetVersionDO getOrCreateBuildingVersion(DatasetVersionCreateReqVO reqVO);

    /**
     * 冻结版本：聚合统计、生成资产文件、状态 BUILDING -> RELEASED。
     * useType 使用类型（SIMULATION 仿真 / REPLAY 回灌）随发布落库；仿真数据集且 useType=SIMULATION 时触发预热
     */
    DatasetVersionDO releaseVersion(Long versionId, String useType);

    /**
     * 事务内执行发布收尾（内部方法，由 {@link #releaseVersion} 持锁后通过代理调用，请勿直接调用）：
     * casFreeze（BUILDING -> RELEASED + 冻结字段 + 使用类型）、回填条目 pt、更新数据集 latestVersionId
     * 同事务提交，消除“已 RELEASED 但 pt 空/latest 未指向”的崩溃中间态
     */
    void finalizeReleaseInTx(Long versionId, Long datasetId,
                             DatasetAssetWriter.WriteResult writeResult, LocalDateTime freezeTime,
                             String useType);

    /**
     * 弃用版本
     */
    DatasetVersionDO deprecateVersion(Long versionId);

    /**
     * 更新版本变更说明（仅更新 description 字段，不校验版本状态）
     */
    void updateDescription(Long versionId, String description);

    /**
     * 对比两个版本的条目差集
     */
    DatasetVersionDiffRespVO diffVersions(Long versionId1, Long versionId2);
}
