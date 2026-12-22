package com.deepway.adc.datamini.service;

import com.deepway.adc.datamini.controller.vo.clip.ClipRespVO;

/**
 * Clip 详情服务
 */
public interface ClipDetailService {

    /**
     * 按 clipNo 查 Clip 详情（含标签回填）
     * <p>失败：404（Clip 不存在）
     */
    ClipRespVO getDetail(String clipNo);
}
