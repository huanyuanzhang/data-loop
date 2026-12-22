package com.deepway.adc.system.repository.open;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import com.deepway.adc.system.dal.dataobject.open.AppTenantDO;
import com.deepway.adc.system.dal.mapper.open.AppTenantMapper;
import com.deepway.adc.system.framework.open.OpenOperator;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 应用与租户授权 Repository
 */
@Repository
public class AppTenantRepository {

    @Resource
    private AppTenantMapper appTenantMapper;

    /**
     * 授权租户：已撤销的授权复活原行并更新有效期，从未授权过才新增。
     * 撤销是逻辑删除，而唯一索引 uk_system_open_app_tenant_app_tenant 不含 deleted，
     * 直接 insert 会撞唯一键。
     */
    public void grant(Long appId, Long tenantId, LocalDateTime expireAt) {
        // 复活分支是手写 SQL，框架的自动填充不生效，更新人须在此显式取出
        String operator = OpenOperator.currentName();
        if (appTenantMapper.revive(appId, tenantId, expireAt, operator) > 0) {
            return;
        }
        AppTenantDO record = new AppTenantDO();
        record.setAppId(appId);
        record.setTenantId(tenantId);
        record.setExpireAt(expireAt);
        record.setCreator(operator);
        record.setUpdater(operator);
        appTenantMapper.insert(record);
    }

    public void revoke(Long appId, Long tenantId) {
        LambdaQueryWrapper<AppTenantDO> queryWrapper = new LambdaQueryWrapperX<AppTenantDO>()
                .eq(AppTenantDO::getAppId, appId)
                .eq(AppTenantDO::getTenantId, tenantId);
        AppTenantDO grant = appTenantMapper.selectOne(queryWrapper);
        if (grant == null) {
            return;
        }
        // clean() 清空审计字段：update_time 为 null 才会被自动填充刷新，updater 再显式写当前操作人姓名
        grant.clean();
        grant.setUpdater(OpenOperator.currentName());
        appTenantMapper.deleteById(grant);
    }

    public AppTenantDO getByAppIdAndTenantId(Long appId, Long tenantId) {
        LambdaQueryWrapper<AppTenantDO> queryWrapper = new LambdaQueryWrapperX<AppTenantDO>()
                .eq(AppTenantDO::getAppId, appId)
                .eq(AppTenantDO::getTenantId, tenantId);
        return appTenantMapper.selectOne(queryWrapper);
    }

    /**
     * 校验租户是否被授权且未过期。
     * expire_at IS NULL 表示永不过期；撤销授权后由 portal 同步删除 adc-open 的兜底缓存键。
     */
    public boolean isTenantAuthorized(Long appId, Long tenantId) {
        AppTenantDO record = getByAppIdAndTenantId(appId, tenantId);
        if (record == null) {
            return false;
        }
        return record.getExpireAt() == null || record.getExpireAt().isAfter(LocalDateTime.now());
    }

    public List<AppTenantDO> listByAppId(Long appId) {
        LambdaQueryWrapper<AppTenantDO> queryWrapper = new LambdaQueryWrapperX<AppTenantDO>()
                .eq(AppTenantDO::getAppId, appId);
        return appTenantMapper.selectList(queryWrapper);
    }

}
