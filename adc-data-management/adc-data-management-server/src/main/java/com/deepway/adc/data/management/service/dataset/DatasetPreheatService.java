package com.deepway.adc.data.management.service.dataset;

import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetVersionDO;

/**
 * 数据集版本预热 Service（仿真数据集发布后异步触发仿真平台预热）
 */
public interface DatasetPreheatService {

    /**
     * 异步触发版本预热：置预热状态 PENDING，异步调用仿真平台预热接口并回写任务 ID 与状态
     *
     * @param version 已发布版本（需含 datasetNo）
     */
    void triggerPreheatAsync(DatasetVersionDO version, String datasetNo);

    /**
     * 根据版本 ID 手动同步触发预热：仅预热状态为 FAILED / CANCELLED 的仿真数据集版本允许重新触发，
     * 调用失败时预热状态置 FAILED 并抛出异常
     *
     * @param versionId 数据集版本 ID
     */
    void triggerPreheatByVersionId(Long versionId);

}
