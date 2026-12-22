package com.deepway.adc.system.repository.open.query;

import com.deepway.adc.framework.common.pojo.PageParam;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import com.deepway.adc.system.dal.dataobject.open.ServiceGroupDO;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * Repository 层服务组分页查询条件。
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class ServiceGroupPageQuery extends PageParam {

    private String name;

    public LambdaQueryWrapperX<ServiceGroupDO> toWrapper() {
        return new LambdaQueryWrapperX<ServiceGroupDO>()
                .likeIfPresent(ServiceGroupDO::getName, name)
                .orderByDesc(ServiceGroupDO::getId);
    }

}
