package com.deepway.adc.system.repository.open;

import cn.hutool.core.collection.CollUtil;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import com.deepway.adc.framework.mybatis.core.util.MyBatisUtils;
import com.deepway.adc.system.dal.dataobject.open.ServiceGroupDO;
import com.deepway.adc.system.dal.mapper.open.ServiceGroupMapper;
import com.deepway.adc.system.enums.open.EnabledStatusEnum;
import com.deepway.adc.system.framework.open.OpenOperator;
import com.deepway.adc.system.repository.open.query.ServiceGroupPageQuery;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.Collections;
import java.util.List;

/**
 * 服务组 Repository
 */
@Repository
public class ServiceGroupRepository {

    @Resource
    private ServiceGroupMapper serviceGroupMapper;

    public ServiceGroupDO getById(Long id) {
        return serviceGroupMapper.selectById(id);
    }

    public List<ServiceGroupDO> listByIds(Collection<Long> ids) {
        if (CollUtil.isEmpty(ids)) {
            return Collections.emptyList();
        }
        return serviceGroupMapper.selectByIds(ids);
    }

    /**
     * 按 ID 集合筛选启用中的服务组。
     * 服务组只禁用不删除，禁用的组内 API 对所有应用立即不可调用，
     * 因此鉴权与门户展示都必须过掉禁用态的组。
     */
    public List<ServiceGroupDO> listEnabledByIds(Collection<Long> ids) {
        if (CollUtil.isEmpty(ids)) {
            return Collections.emptyList();
        }
        LambdaQueryWrapper<ServiceGroupDO> queryWrapper = new LambdaQueryWrapperX<ServiceGroupDO>()
                .in(ServiceGroupDO::getId, ids)
                .eq(ServiceGroupDO::getEnabledStatus, EnabledStatusEnum.ENABLED.getValue());
        return serviceGroupMapper.selectList(queryWrapper);
    }

    public PageResult<ServiceGroupDO> page(ServiceGroupPageQuery query) {
        Page<ServiceGroupDO> page = MyBatisUtils.buildPage(query);
        serviceGroupMapper.selectPage(page, query.toWrapper());
        return new PageResult<>(page.getRecords(), page.getTotal());
    }

    public void insert(ServiceGroupDO group) {
        String operator = OpenOperator.currentName();
        group.setCreator(operator);
        group.setUpdater(operator);
        serviceGroupMapper.insert(group);
    }

    public void updateById(ServiceGroupDO group) {
        group.setUpdater(OpenOperator.currentName());
        serviceGroupMapper.updateById(group);
    }

}
