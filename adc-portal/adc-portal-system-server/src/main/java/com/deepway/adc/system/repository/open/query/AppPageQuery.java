package com.deepway.adc.system.repository.open.query;

import com.deepway.adc.framework.common.pojo.PageParam;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import com.deepway.adc.system.dal.dataobject.open.AppDO;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * Repository 层应用分页查询条件。
 * 查询条件与条件组装一起内聚在此，Repository 不再逐字段拆 Controller VO。
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class AppPageQuery extends PageParam {

    private String appName;
    private String appCode;
    private Integer enabledStatus;

    public LambdaQueryWrapperX<AppDO> toWrapper() {
        return new LambdaQueryWrapperX<AppDO>()
                .likeIfPresent(AppDO::getAppName, appName)
                .eqIfPresent(AppDO::getAppCode, appCode)
                .eqIfPresent(AppDO::getEnabledStatus, enabledStatus)
                .orderByDesc(AppDO::getId);
    }

}
