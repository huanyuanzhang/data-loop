package com.deepway.adc.data.management.service.datajob.repository.impl;

import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.deepway.adc.data.management.service.datajob.entity.EdgeAgentDO;
import com.deepway.adc.data.management.service.datajob.mapper.EdgeAgentMapper;
import com.deepway.adc.data.management.service.datajob.repository.EdgeAgentRepository;
import org.springframework.stereotype.Service;

/**
 * 边缘 Agent Repository 实现
 */
@Service
public class EdgeAgentRepositoryImpl extends ServiceImpl<EdgeAgentMapper, EdgeAgentDO>
        implements EdgeAgentRepository {

    @Override
    public boolean addOrUpdate(EdgeAgentDO agent) {
        // 避免 MyBatis-Plus 自动填充时间被覆盖，置 null 让 DB 层处理
        agent.setCreateTime(null);
        agent.setUpdateTime(null);
        return this.saveOrUpdate(agent);
    }

    @Override
    public EdgeAgentDO getByAgentId(String agentId) {
        return lambdaQuery()
                .eq(EdgeAgentDO::getAgentId, agentId)
                .last("limit 1")
                .one();
    }

    @Override
    public void updateStatus(Long id, Integer status) {
        lambdaUpdate()
                .eq(EdgeAgentDO::getId, id)
                .set(EdgeAgentDO::getStatus, status)
                .update();
    }
}
