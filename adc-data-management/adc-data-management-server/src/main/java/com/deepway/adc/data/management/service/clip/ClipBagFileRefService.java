package com.deepway.adc.data.management.service.clip;

import com.deepway.adc.data.management.dal.dataobject.clip.ClipBagFileRefDO;

import java.util.List;

/**
 * Clip 与 Bag 文件关联 Service
 */
public interface ClipBagFileRefService {

    /**
     * 根据 Clip ID 查询关联的 BagFile 列表
     */
    List<ClipBagFileRefDO> listByClipId(Long clipId);

    /**
     * 批量保存 Clip 与 BagFile 的关联关系（已存在的跳过）
     */
    void saveBatchIfNotExist(List<ClipBagFileRefDO> refs);

}
