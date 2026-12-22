package com.deepway.adc.data.management.service.pipeline.bagmerge;

import cn.hutool.core.collection.CollectionUtil;
import cn.hutool.core.util.ObjectUtil;
import cn.hutool.core.util.StrUtil;
import com.deepway.adc.data.management.service.pipeline.BasePipelineRequest;
import lombok.Data;
import lombok.EqualsAndHashCode;
import org.apache.commons.lang.StringUtils;

import java.util.List;

/**
 * 切片解压完成触发流水线请求
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class EbagMergePipelineRequest extends BasePipelineRequest {

    private String pipelineId;

    /**
     * ebag的BOS路径数组
     */
    private List<String> triggerPathList;
    /**
     * 车辆ID
     */
    private String eventId;

    /**
     * 租户ID（透传到流水线input，回调消费时用于区分租户）
     */
    private Long tenantId;


    @Override
    public String getPipelineId() {
        return pipelineId;
    }

    @Override
    protected void validate() {
        if (CollectionUtil.isEmpty(triggerPathList)) {
            throw new IllegalArgumentException("triggerPathList不能为空");
        }
        if (StringUtils.isEmpty(eventId)) {
            throw new IllegalArgumentException("eventId不能为空");
        }
    }
}
