package com.deepway.adc.data.management.service.pipeline.slice;

import cn.hutool.core.util.StrUtil;
import com.alibaba.fastjson.JSONObject;
import com.deepway.adc.data.management.service.pipeline.BasePipelineRequest;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 切片解压完成触发流水线请求
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class McapConvertPipelineRequest extends BasePipelineRequest {

    /**
     * TODO 替换为实际的切片解压后处理流水线ID
     */
    private String pipelineId;

    /**
     * 解压后BOS路径
     */
    private String unzipPath;
    /**
     * 车辆ID
     */
    private String vehicleId;
    /**
     * 采集日期YYYYMMDD
     */
    private String collectDate;
    /**
     * 切片数据编号
     */
    private String sourceDataNo;
    /**
     * 来源类型：slice
     */
    private String sourceType = "slice";
    /**
     * 主题/模块：pnc/alg等
     */
    private String topicProfile;

    /**
     * 可视化数据路径
     */
    private String vizDataDir;

    /**
     * 租户ID（透传到流水线input，回调消费时用于区分租户）
     */
    private Long tenantId;

    /**
     * 锚点时间（纳秒时间戳，PingCode问题发生时间）
     */
    private Long anchorTimeNs;

    /**
     * topic导出配置json
     *
     * {
     *       "description": "All non-raw-sensor topics plus selected lidar pointclouds and H265 camera images.",
     *       "include_all": true,
     *       "unknown_topic_policy": "passthrough",
     *       "exclude": {
     *         "sensor_kinds": [
     *           "camera",
     *           "lidar",
     *           "radar"
     *         ],
     *         "topics": [
     *           "/perception/nn/occ"
     *         ]
     *       },
     *       "include": {
     *         "sensor_topics": [
     *           "/data_interface/sensor/front_long_lidar/pointcloud",
     *           "/data_interface/sensor/front_wide_camera/image_h265compressed"
     *         ]
     *       }
     *     }
     */
    private JSONObject topicProfileConfig;

    @Override
    public String getPipelineId() {
        return pipelineId;
    }

    @Override
    protected void validate() {
        if (StrUtil.isBlank(unzipPath)) {
            throw new IllegalArgumentException("unzipPath不能为空");
        }
        if (StrUtil.isBlank(vehicleId)) {
            throw new IllegalArgumentException("vehicleId不能为空");
        }
        if (StrUtil.isBlank(collectDate)) {
            throw new IllegalArgumentException("collectDate不能为空");
        }
        if (StrUtil.isBlank(sourceDataNo)) {
            throw new IllegalArgumentException("sliceDataNo不能为空");
        }
        if (StrUtil.isBlank(sourceType)) {
            throw new IllegalArgumentException("sourceType不能为空");
        }
        if (StrUtil.isBlank(topicProfile)) {
            throw new IllegalArgumentException("topicProfile不能为空");
        }
    }
}
