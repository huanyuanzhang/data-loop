package com.deepway.adc.system.repository.open;

import cn.hutool.core.collection.CollUtil;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import com.deepway.adc.system.dal.dataobject.open.ApiServiceGroupDO;
import com.deepway.adc.system.dal.mapper.open.ApiServiceGroupMapper;
import com.deepway.adc.system.framework.open.OpenOperator;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.Collections;
import java.util.List;
import java.util.stream.Collectors;

/**
 * API 与服务组关联 Repository
 */
@Repository
public class ApiServiceGroupRepository {

    @Resource
    private ApiServiceGroupMapper apiServiceGroupMapper;

    /**
     * 加入服务组：已移出的关联复活原行，从未关联过才新增。
     * 移出是逻辑删除，而唯一索引 uk_system_open_api_service_group_api_group 不含 deleted，
     * 直接 insert 会撞唯一键。
     */
    public void addApiToGroup(Long apiId, Long groupId) {
        // 复活分支是手写 SQL，框架的自动填充不生效，更新人须在此显式取出
        String operator = OpenOperator.currentName();
        if (apiServiceGroupMapper.revive(apiId, groupId, operator) > 0) {
            return;
        }
        ApiServiceGroupDO rel = new ApiServiceGroupDO();
        rel.setApiId(apiId);
        rel.setGroupId(groupId);
        rel.setCreator(operator);
        rel.setUpdater(operator);
        apiServiceGroupMapper.insert(rel);
    }

    public void removeApiFromGroup(Long apiId, Long groupId) {
        LambdaQueryWrapper<ApiServiceGroupDO> queryWrapper = new LambdaQueryWrapperX<ApiServiceGroupDO>()
                .eq(ApiServiceGroupDO::getApiId, apiId)
                .eq(ApiServiceGroupDO::getGroupId, groupId);
        ApiServiceGroupDO rel = apiServiceGroupMapper.selectOne(queryWrapper);
        if (rel == null) {
            return;
        }
        // clean() 清空审计字段：update_time 为 null 才会被自动填充刷新，updater 再显式写当前操作人姓名
        rel.clean();
        rel.setUpdater(OpenOperator.currentName());
        apiServiceGroupMapper.deleteById(rel);
    }

    public boolean existsByApiIdAndGroupId(Long apiId, Long groupId) {
        LambdaQueryWrapper<ApiServiceGroupDO> queryWrapper = new LambdaQueryWrapperX<ApiServiceGroupDO>()
                .eq(ApiServiceGroupDO::getApiId, apiId)
                .eq(ApiServiceGroupDO::getGroupId, groupId);
        return apiServiceGroupMapper.exists(queryWrapper);
    }

    public List<Long> listApiIdsByGroupId(Long groupId) {
        LambdaQueryWrapper<ApiServiceGroupDO> queryWrapper = new LambdaQueryWrapperX<ApiServiceGroupDO>()
                .eq(ApiServiceGroupDO::getGroupId, groupId);
        return apiServiceGroupMapper.selectList(queryWrapper).stream()
                .map(ApiServiceGroupDO::getApiId)
                .collect(Collectors.toList());
    }

    public List<Long> listGroupIdsByApiId(Long apiId) {
        LambdaQueryWrapper<ApiServiceGroupDO> queryWrapper = new LambdaQueryWrapperX<ApiServiceGroupDO>()
                .eq(ApiServiceGroupDO::getApiId, apiId);
        return apiServiceGroupMapper.selectList(queryWrapper).stream()
                .map(ApiServiceGroupDO::getGroupId)
                .collect(Collectors.toList());
    }

    public List<ApiServiceGroupDO> listByApiIds(Collection<Long> apiIds) {
        if (CollUtil.isEmpty(apiIds)) {
            return Collections.emptyList();
        }
        LambdaQueryWrapper<ApiServiceGroupDO> queryWrapper = new LambdaQueryWrapperX<ApiServiceGroupDO>()
                .in(ApiServiceGroupDO::getApiId, apiIds);
        return apiServiceGroupMapper.selectList(queryWrapper);
    }

}
