package com.deepway.adc.data.management.framework.datalake;

import cn.hutool.core.util.StrUtil;
import com.deepway.adc.data.management.framework.datalake.config.DataLakeProperties;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * 根据入湖数据路径（是否包含 l2/l4）解析租户ID
 */
@Component
@RequiredArgsConstructor
public class DataLakeTenantResolver {

    private final DataLakeProperties dataLakeProperties;

    public Long resolveTenantId(String bucket, String objectKey) {
        String path = (StrUtil.nullToEmpty(bucket) + "/" + StrUtil.nullToEmpty(objectKey)).toLowerCase();
        if (path.contains("l2")) {
            return dataLakeProperties.getL2TenantId();
        }
        if (path.contains("l4")) {
            return dataLakeProperties.getL4TenantId();
        }
        return dataLakeProperties.getDefaultTenantId();
    }

    /**
     * 流水线回调优先取 input 中的租户ID，为空时回落到 L4 租户
     */
    public Long resolveCallbackTenantId(Long inputTenantId) {
        return inputTenantId != null ? inputTenantId : dataLakeProperties.getL4TenantId();
    }

    public boolean isL2(Long tenantId) {
        return dataLakeProperties.getL2TenantId() != null
                && dataLakeProperties.getL2TenantId().equals(tenantId);
    }

    //todo 后续优化修改为配置成map,避免在代码中写死
    /**
     * 根据租户ID返回路径层级段：L2返回l2，其余（含默认）返回l4
     */
    public String resolvePathSegment(Long tenantId) {
        return isL2(tenantId) ? "l2" : "l4";
    }
}
