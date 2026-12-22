package com.deepway.adc.data.management.enums.dataset;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 数据集任务类型枚举
 */
@Getter
@AllArgsConstructor
public enum DatasetTaskTypeEnum {

    LANE_BEV_2D("lane_bev_2d", "2D BEV 车道线"),
    LANE_BEV("lane_bev", "BEV 车道线"),
    OCC("occ", "占用网络"),
    BARRIER_LIFT("barrier_lift", "护栏抬升"),
    LEADER_CAR("leader_car", "领航车"),
    TRAFFIC_LIGHT("traffic_light", "红绿灯"),
    THREE_D_FUSION("3d_fusion", "3D 融合"),
    AVM("avm", "全景环视"),
    FOUR_D_LANE("4d_lane", "4D 车道线"),
    THREE_D_SEMANTIC_SEG("3d_semantic_seg", "3D 语义分割");

    private final String type;

    private final String desc;

}
