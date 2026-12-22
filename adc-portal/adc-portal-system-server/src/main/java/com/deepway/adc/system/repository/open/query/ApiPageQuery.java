package com.deepway.adc.system.repository.open.query;

import com.deepway.adc.framework.common.pojo.PageParam;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import com.deepway.adc.system.dal.dataobject.open.ApiDO;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * Repository 层 API 分页查询条件。
 * 查询条件与条件组装一起内聚在此，Repository 不再逐字段拆 Controller VO。
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class ApiPageQuery extends PageParam {

    private String name;
    private String path;
    private String method;
    private String invokeType;
    private Integer publishedStatus;

    public LambdaQueryWrapperX<ApiDO> toWrapper() {
        return new LambdaQueryWrapperX<ApiDO>()
                .likeIfPresent(ApiDO::getName, name)
                .likeIfPresent(ApiDO::getPath, path)
                .eqIfPresent(ApiDO::getMethod, method)
                .eqIfPresent(ApiDO::getInvokeType, invokeType)
                .eqIfPresent(ApiDO::getPublishedStatus, publishedStatus)
                .orderByDesc(ApiDO::getId);
    }

}
