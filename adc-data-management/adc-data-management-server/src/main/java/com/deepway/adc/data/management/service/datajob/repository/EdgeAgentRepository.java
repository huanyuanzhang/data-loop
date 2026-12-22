package com.deepway.adc.data.management.service.datajob.repository;

import com.baomidou.mybatisplus.extension.service.IService;
import com.deepway.adc.data.management.service.datajob.entity.EdgeAgentDO;

/**
 * 边缘 Agent Repository
 */
public interface EdgeAgentRepository extends IService<EdgeAgentDO> {

    /**
     * 新增或更新 Agent 记录（按 agentId 判断）
     */
    boolean addOrUpdate(EdgeAgentDO agent);

    /**
     * 按 agentId 查询 Agent
     */
    EdgeAgentDO getByAgentId(String agentId);

    /**
     * 更新 Agent 在线状态
     */
    void updateStatus(Long id, Integer status);
}
