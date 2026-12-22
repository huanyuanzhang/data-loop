package com.deepway.adc.system.repository.open;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import com.deepway.adc.framework.mybatis.core.util.MyBatisUtils;
import com.deepway.adc.system.dal.dataobject.open.AppDO;
import com.deepway.adc.system.dal.mapper.open.AppMapper;
import com.deepway.adc.system.framework.open.OpenOperator;
import com.deepway.adc.system.repository.open.query.AppPageQuery;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

/**
 * 应用 Repository，用业务语言封装查询，不向上暴露 Mapper/Wrapper
 */
@Repository
public class AppRepository {

    @Resource
    private AppMapper appMapper;

    public AppDO getByAppKey(String appKey) {
        LambdaQueryWrapper<AppDO> queryWrapper = new LambdaQueryWrapperX<AppDO>()
                .eq(AppDO::getAppKey, appKey);
        return appMapper.selectOne(queryWrapper);
    }

    public AppDO getById(Long id) {
        return appMapper.selectById(id);
    }

    public boolean existsByAppCode(String appCode) {
        LambdaQueryWrapper<AppDO> queryWrapper = new LambdaQueryWrapperX<AppDO>()
                .eq(AppDO::getAppCode, appCode);
        return appMapper.exists(queryWrapper);
    }

    public PageResult<AppDO> page(AppPageQuery query) {
        Page<AppDO> page = MyBatisUtils.buildPage(query);
        appMapper.selectPage(page, query.toWrapper());
        return new PageResult<>(page.getRecords(), page.getTotal());
    }

    public void insert(AppDO app) {
        String operator = OpenOperator.currentName();
        app.setCreator(operator);
        app.setUpdater(operator);
        appMapper.insert(app);
    }

    public void updateById(AppDO app) {
        app.setUpdater(OpenOperator.currentName());
        appMapper.updateById(app);
    }

}
