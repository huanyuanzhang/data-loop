package com.deepway.adc.data.collection.service.tagging;

import com.deepway.adc.data.collection.controller.admin.tagging.vo.TagPanelRespVO;

import java.time.LocalDate;

/**
 * 管理后台 - 打标面板 Service。
 *
 * <p>按 vehicleNo + bizDate 跨进行中计划合并去重后返回标签面板。
 * 同一辆车一天可命中多个进行中计划，跨计划相同 (tagCode, tagValue) 按
 * sort_order ASC、plan_id ASC、id ASC 取首条保留。</p>
 */
public interface TagPanelService {

    /**
     * 查询某车某天的打标面板。
     *
     * @param vehicleNo 车辆编号
     * @param bizDate   业务日期（Asia/Shanghai）
     * @return 面板响应，无命中计划时返回空面板（groups=[], planIds=[]）
     */
    TagPanelRespVO getPanel(String vehicleNo, LocalDate bizDate);
}
