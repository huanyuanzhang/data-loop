package com.deepway.adc.system.repository.open;

import cn.hutool.core.collection.CollUtil;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.metadata.TableFieldInfo;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import com.deepway.adc.framework.mybatis.core.util.MyBatisUtils;
import com.deepway.adc.system.dal.dataobject.open.ApiDO;
import com.deepway.adc.system.dal.dataobject.open.ApiServiceGroupDO;
import com.deepway.adc.system.dal.mapper.open.ApiMapper;
import com.deepway.adc.system.dal.mapper.open.ApiServiceGroupMapper;
import com.deepway.adc.system.enums.open.ExternalVisibleEnum;
import com.deepway.adc.system.enums.open.PublishedStatusEnum;
import com.deepway.adc.system.framework.open.OpenOperator;
import com.deepway.adc.system.repository.open.query.ApiPageQuery;
import com.deepway.adc.system.repository.open.query.PublishedApiPageQuery;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.Collections;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * API Repository
 */
@Repository
public class ApiRepository {

    @Resource
    private ApiMapper apiMapper;
    @Resource
    private ApiServiceGroupMapper apiServiceGroupMapper;

    /** Schema 是 TEXT 大字段，目录列表与鉴权路由都不消费它，按属性名排除，避免整段文档随分页与缓存重建带出 */
    private static final Set<String> SCHEMA_FIELDS = Set.of("requestSchema", "responseSchema");

    private static boolean withoutSchema(TableFieldInfo field) {
        return !SCHEMA_FIELDS.contains(field.getProperty());
    }

    public ApiDO getByApiCode(String apiCode) {
        LambdaQueryWrapper<ApiDO> queryWrapper = new LambdaQueryWrapperX<ApiDO>()
                .eq(ApiDO::getApiCode, apiCode);
        return apiMapper.selectOne(queryWrapper);
    }

    public ApiDO getById(Long id) {
        return apiMapper.selectById(id);
    }

    /** 按业务标识查已发布且外网展示的 API，Schema 大字段一并带出，供门户详情页渲染参数文档；不展示接口不出现在目录，鉴权路由不走此方法 */
    public ApiDO getPublishedByApiCode(String apiCode) {
        LambdaQueryWrapper<ApiDO> queryWrapper = new LambdaQueryWrapperX<ApiDO>()
                .eq(ApiDO::getApiCode, apiCode)
                .eq(ApiDO::getPublishedStatus, PublishedStatusEnum.PUBLISHED.getValue())
                .eq(ApiDO::getExternalVisible, ExternalVisibleEnum.VISIBLE.getValue());
        return apiMapper.selectOne(queryWrapper);
    }

    public ApiDO getByPathAndMethod(String path, String method) {
        LambdaQueryWrapper<ApiDO> queryWrapper = new LambdaQueryWrapperX<ApiDO>()
                .eq(ApiDO::getPath, path)
                .eq(ApiDO::getMethod, method);
        return apiMapper.selectOne(queryWrapper);
    }

    public List<ApiDO> listByIds(Collection<Long> ids) {
        if (CollUtil.isEmpty(ids)) {
            return Collections.emptyList();
        }
        LambdaQueryWrapper<ApiDO> queryWrapper = new LambdaQueryWrapperX<ApiDO>()
                .in(ApiDO::getId, ids);
        return apiMapper.selectList(queryWrapper);
    }

    /**
     * 全部已发布且外网展示的 API，供公开 API 目录的分组导航与计数；不展示接口不计入
     */
    public List<ApiDO> listPublished() {
        LambdaQueryWrapper<ApiDO> queryWrapper = new LambdaQueryWrapperX<ApiDO>()
                .eq(ApiDO::getPublishedStatus, PublishedStatusEnum.PUBLISHED.getValue())
                .eq(ApiDO::getExternalVisible, ExternalVisibleEnum.VISIBLE.getValue())
                .orderByAsc(ApiDO::getPath);
        queryWrapper.select(ApiDO.class, ApiRepository::withoutSchema);
        return apiMapper.selectList(queryWrapper);
    }

    /**
     * 已发布 API 的服务端分页查询：支持按服务组筛选与关键词搜索（名称/路径/描述），供公开目录使用
     */
    public PageResult<ApiDO> pagePublished(PublishedApiPageQuery query) {
        List<Long> apiIds = null;
        if (query.getGroupId() != null) {
            // 组内无 API 时直接短路返回空页，避免 in() 空集合导致的 SQL 异常
            LambdaQueryWrapper<ApiServiceGroupDO> relWrapper = new LambdaQueryWrapperX<ApiServiceGroupDO>()
                    .eq(ApiServiceGroupDO::getGroupId, query.getGroupId());
            apiIds = apiServiceGroupMapper.selectList(relWrapper).stream()
                    .map(ApiServiceGroupDO::getApiId)
                    .distinct()
                    .collect(Collectors.toList());
            if (apiIds.isEmpty()) {
                return new PageResult<>(Collections.emptyList(), 0L);
            }
        }
        Page<ApiDO> page = MyBatisUtils.buildPage(query);
        LambdaQueryWrapperX<ApiDO> queryWrapper = query.toWrapper(apiIds);
        queryWrapper.select(ApiDO.class, ApiRepository::withoutSchema);
        apiMapper.selectPage(page, queryWrapper);
        return new PageResult<>(page.getRecords(), page.getTotal());
    }

    /** 管理端分页保留 Schema 列：列表要据此显示参数定义是否已登记，与门户目录的取舍不同 */
    public PageResult<ApiDO> page(ApiPageQuery query) {
        Page<ApiDO> page = MyBatisUtils.buildPage(query);
        apiMapper.selectPage(page, query.toWrapper());
        return new PageResult<>(page.getRecords(), page.getTotal());
    }

    /**
     * 查询指定服务组下所有已发布的 API。
     * 两步查询封装在 Repository 内：先查关联表得到 apiId 集合，再按主键查 API 表，
     * 避免 Service 感知关联表结构。
     */
    public List<ApiDO> listPublishedByGroupIds(Collection<Long> groupIds) {
        if (CollUtil.isEmpty(groupIds)) {
            return Collections.emptyList();
        }
        LambdaQueryWrapper<ApiServiceGroupDO> relWrapper = new LambdaQueryWrapperX<ApiServiceGroupDO>()
                .in(ApiServiceGroupDO::getGroupId, groupIds);
        List<Long> apiIds = apiServiceGroupMapper.selectList(relWrapper).stream()
                .map(ApiServiceGroupDO::getApiId)
                .distinct()
                .collect(Collectors.toList());
        if (CollUtil.isEmpty(apiIds)) {
            return Collections.emptyList();
        }
        LambdaQueryWrapper<ApiDO> queryWrapper = new LambdaQueryWrapperX<ApiDO>()
                .in(ApiDO::getId, apiIds)
                .eq(ApiDO::getPublishedStatus, PublishedStatusEnum.PUBLISHED.getValue());
        queryWrapper.select(ApiDO.class, ApiRepository::withoutSchema);
        return apiMapper.selectList(queryWrapper);
    }

    public void insert(ApiDO api) {
        String operator = OpenOperator.currentName();
        api.setCreator(operator);
        api.setUpdater(operator);
        apiMapper.insert(api);
    }

    public void updateById(ApiDO api) {
        api.setUpdater(OpenOperator.currentName());
        apiMapper.updateById(api);
    }

}
