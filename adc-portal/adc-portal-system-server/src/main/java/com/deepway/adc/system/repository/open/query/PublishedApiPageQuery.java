package com.deepway.adc.system.repository.open.query;

import cn.hutool.core.collection.CollUtil;
import cn.hutool.core.util.StrUtil;
import com.deepway.adc.framework.common.pojo.PageParam;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import com.deepway.adc.system.dal.dataobject.open.ApiDO;
import com.deepway.adc.system.enums.open.ExternalVisibleEnum;
import com.deepway.adc.system.enums.open.PublishedStatusEnum;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.util.Collection;

/**
 * Repository 层已发布 API 公开目录分页查询条件。
 * 服务组筛选先在关联表换算成 apiId 集合再传入，Query 只负责把集合拼进 Wrapper。
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class PublishedApiPageQuery extends PageParam {

    private String keyword;
    private Long groupId;

    public LambdaQueryWrapperX<ApiDO> toWrapper(Collection<Long> apiIds) {
        LambdaQueryWrapperX<ApiDO> wrapper = new LambdaQueryWrapperX<ApiDO>()
                .eq(ApiDO::getPublishedStatus, PublishedStatusEnum.PUBLISHED.getValue())
                .eq(ApiDO::getExternalVisible, ExternalVisibleEnum.VISIBLE.getValue());
        if (CollUtil.isNotEmpty(apiIds)) {
            wrapper.in(ApiDO::getId, apiIds);
        }
        if (StrUtil.isNotBlank(keyword)) {
            String trimmed = keyword.trim();
            wrapper.and(w -> w.like(ApiDO::getName, trimmed)
                    .or().like(ApiDO::getPath, trimmed)
                    .or().like(ApiDO::getDescription, trimmed));
        }
        // orderByAsc 未被 LambdaQueryWrapperX 覆写，返回的是 MP 基类类型，不能链在末尾
        wrapper.orderByAsc(ApiDO::getPath);
        return wrapper;
    }

}
