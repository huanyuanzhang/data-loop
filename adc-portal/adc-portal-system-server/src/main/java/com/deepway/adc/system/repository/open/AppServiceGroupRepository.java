package com.deepway.adc.system.repository.open;

import cn.hutool.core.collection.CollUtil;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import com.deepway.adc.system.dal.dataobject.open.AppServiceGroupDO;
import com.deepway.adc.system.dal.mapper.open.AppServiceGroupMapper;
import com.deepway.adc.system.framework.open.OpenOperator;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.Collection;
import java.util.Collections;
import java.util.List;
import java.util.stream.Collectors;

/**
 * 应用与服务组授权 Repository
 */
@Repository
public class AppServiceGroupRepository {

    @Resource
    private AppServiceGroupMapper appServiceGroupMapper;

    /**
     * 授权服务组：已撤销的授权复活原行并更新有效期，从未授权过才新增。
     * 撤销是逻辑删除，行仍在表里，而唯一索引 uk_system_open_app_service_group_app_group 不含 deleted，
     * 直接 insert 会撞唯一键，因此必须先尝试复活。
     */
    public void grant(Long appId, Long groupId, LocalDateTime expireAt) {
        // 复活分支是手写 SQL，框架的自动填充不生效，更新人须在此显式取出
        String operator = OpenOperator.currentName();
        if (appServiceGroupMapper.revive(appId, groupId, expireAt, operator) > 0) {
            return;
        }
        AppServiceGroupDO record = new AppServiceGroupDO();
        record.setAppId(appId);
        record.setGroupId(groupId);
        record.setExpireAt(expireAt);
        record.setCreator(operator);
        record.setUpdater(operator);
        appServiceGroupMapper.insert(record);
    }

    public void revoke(Long appId, Long groupId) {
        LambdaQueryWrapper<AppServiceGroupDO> queryWrapper = new LambdaQueryWrapperX<AppServiceGroupDO>()
                .eq(AppServiceGroupDO::getAppId, appId)
                .eq(AppServiceGroupDO::getGroupId, groupId);
        AppServiceGroupDO grant = appServiceGroupMapper.selectOne(queryWrapper);
        if (grant == null) {
            return;
        }
        // clean() 清空审计字段：update_time 为 null 才会被自动填充刷新，updater 再显式写当前操作人姓名
        grant.clean();
        grant.setUpdater(OpenOperator.currentName());
        appServiceGroupMapper.deleteById(grant);
    }

    public AppServiceGroupDO getByAppIdAndGroupId(Long appId, Long groupId) {
        LambdaQueryWrapper<AppServiceGroupDO> queryWrapper = new LambdaQueryWrapperX<AppServiceGroupDO>()
                .eq(AppServiceGroupDO::getAppId, appId)
                .eq(AppServiceGroupDO::getGroupId, groupId);
        return appServiceGroupMapper.selectOne(queryWrapper);
    }

    /**
     * 查询应用当前有效的服务组 ID。
     * 过期判断下沉到 SQL：expire_at IS NULL（永不过期）或晚于当前时间，
     * 避免把全部授权加载到 Java 侧再过滤。
     */
    public List<Long> listEffectiveGroupIds(Long appId) {
        LocalDateTime now = LocalDateTime.now();
        LambdaQueryWrapper<AppServiceGroupDO> queryWrapper = new LambdaQueryWrapperX<AppServiceGroupDO>()
                .eq(AppServiceGroupDO::getAppId, appId)
                .and(w -> w.isNull(AppServiceGroupDO::getExpireAt)
                        .or().gt(AppServiceGroupDO::getExpireAt, now));
        return appServiceGroupMapper.selectList(queryWrapper).stream()
                .map(AppServiceGroupDO::getGroupId)
                .collect(Collectors.toList());
    }

    public List<AppServiceGroupDO> listByAppId(Long appId) {
        LambdaQueryWrapper<AppServiceGroupDO> queryWrapper = new LambdaQueryWrapperX<AppServiceGroupDO>()
                .eq(AppServiceGroupDO::getAppId, appId);
        return appServiceGroupMapper.selectList(queryWrapper);
    }

    /**
     * 查询授权了指定服务组的应用主键集合（去重），用于授权变更时定向失效缓存。
     * 缓存 key 也用 appId，因此这里无需回主表换 app_code，单跳即可完成失效。
     */
    public List<Long> listAppIdsByGroupIds(Collection<Long> groupIds) {
        if (CollUtil.isEmpty(groupIds)) {
            return Collections.emptyList();
        }
        LambdaQueryWrapper<AppServiceGroupDO> queryWrapper = new LambdaQueryWrapperX<AppServiceGroupDO>()
                .in(AppServiceGroupDO::getGroupId, groupIds);
        return appServiceGroupMapper.selectList(queryWrapper).stream()
                .map(AppServiceGroupDO::getAppId)
                .distinct()
                .collect(Collectors.toList());
    }

}
