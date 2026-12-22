// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { getLegendItemForTopic } from "./legendTopicMap";
import {
  AEB_LABEL_COLOR,
  AVM_LINE_COLOR,
  FUSION_OCC_LABEL_COLOR,
  FUSION_OCC_POLYGON_COLOR,
  FUSION_OCC_VELOCITY_COLOR,
  NN_OCC_COLORS,
  OCC_POLYGON_COLOR,
  SAFETY_VIRTUAL_SCENE_PREDICTION_COLOR,
  VLD_CURB_COLOR,
  VOCC_POLYGON_COLOR,
  colorToCss,
} from "../../messageConverters/colors";

describe("getLegendItemForTopic", () => {
  it("maps safety virtual scene prediction before the generic prediction rule", () => {
    const item = getLegendItemForTopic("/pnc/safety/virtual_scene/prediction");

    expect(item.category).toBe("安全场景");
    expect(item.label).toBe("Safety Virtual Prediction");
    expect(item.description).toContain("醒目黄色");
    expect(item.color).toEqual({
      kind: "categorical",
      entries: expect.arrayContaining([
        {
          label: "预测框（醒目黄）",
          color: colorToCss(SAFETY_VIRTUAL_SCENE_PREDICTION_COLOR),
        },
      ]),
    });
  });

  it("maps the AVM lane topic to a distinct points-only lane legend", () => {
    const item = getLegendItemForTopic("/perception/nn/avm_edge");

    expect(item.category).toBe("车道线");
    expect(item.label).toBe("AVM");
    expect(item.color).toEqual({
      kind: "categorical",
      entries: [
        { label: "实线", shape: "line", color: colorToCss(AVM_LINE_COLOR) },
        { label: "虚线", shape: "dashedLine", color: colorToCss(AVM_LINE_COLOR) },
        { label: "路沿", shape: "line", color: colorToCss(VLD_CURB_COLOR) },
      ],
    });
  });

  it("maps the NN VOCC polygons topic to the VOCC legend", () => {
    const item = getLegendItemForTopic("/perception/nn/vocc_polygons");

    expect(item.category).toBe("VOCC");
    expect(item.label).toBe("Polygon");
    expect(item.color).toEqual({
      kind: "single",
      color: colorToCss(VOCC_POLYGON_COLOR),
      shape: "line",
    });
  });

  it("maps Fusion OCC to its polygon, velocity, and label legend", () => {
    const item = getLegendItemForTopic("/perception/nn/fusion_occ");

    expect(item.category).toBe("障碍物");
    expect(item.label).toBe("Fusion OCC");
    expect(item.color).toEqual({
      kind: "categorical",
      entries: [
        {
          label: "占用多边形",
          shape: "line",
          color: colorToCss(FUSION_OCC_POLYGON_COLOR),
        },
        {
          label: "速度箭头",
          shape: "arrow",
          color: colorToCss(FUSION_OCC_VELOCITY_COLOR),
        },
        {
          label: "ID 标签",
          shape: "text",
          color: colorToCss(FUSION_OCC_LABEL_COLOR),
        },
      ],
    });
  });

  it("maps NN OCC to voxel state and semantic colors instead of obstacle markers", () => {
    const item = getLegendItemForTopic("/perception/nn/occ");

    expect(item.category).toBe("占用栅格");
    expect(item.label).toBe("NN OCC");
    expect(item.color).toEqual({
      kind: "categorical",
      entries: [
        { kind: "header", label: "体素状态 / 类型" },
        { label: "地面体素（type 1）", color: colorToCss(NN_OCC_COLORS.ground) },
        { label: "占用体素（type 2 / occupied）", color: colorToCss(NN_OCC_COLORS.occupied) },
        { label: "空闲体素（dense state 1）", color: colorToCss(NN_OCC_COLORS.free) },
        { label: "未知体素（dense state 0）", color: colorToCss(NN_OCC_COLORS.unknown) },
        { kind: "header", label: "消息提供时优先使用表面/语义颜色" },
        { label: "路沿（surface type 3）", color: colorToCss(NN_OCC_COLORS.surface.curb) },
        { label: "墙体（surface type 4）", color: colorToCss(NN_OCC_COLORS.surface.wall) },
        { label: "植被（surface type 5）", color: colorToCss(NN_OCC_COLORS.surface.vegetation) },
        { label: "车辆（semantic id）", color: colorToCss(NN_OCC_COLORS.semantic.vehicle) },
        { label: "行人（semantic id）", color: colorToCss(NN_OCC_COLORS.semantic.pedestrian) },
        {
          label: "自行车/三轮车（semantic id）",
          color: colorToCss(NN_OCC_COLORS.semantic.bicycle),
        },
        { label: "锥桶（semantic id）", color: colorToCss(NN_OCC_COLORS.semantic.trafficCone) },
      ],
    });
  });

  it("keeps the regular OCC polygons topic separate", () => {
    const item = getLegendItemForTopic("/perception/em/occ_polygons");

    expect(item.category).toBe("障碍物");
    expect(item.label).toBe("OCC Polygon");
    expect(item.color).toEqual({
      kind: "single",
      color: colorToCss(OCC_POLYGON_COLOR),
      shape: "line",
    });
  });

  it("maps Inner OCC polygons to the converter's orange legend", () => {
    const item = getLegendItemForTopic("/perception/em/inner/occ_polygons");

    expect(item).toEqual({
      category: "障碍物",
      label: "Inner OCC Polygon",
      color: {
        kind: "single",
        color: colorToCss(VOCC_POLYGON_COLOR),
        shape: "line",
      },
      topicName: "/perception/em/inner/occ_polygons",
      description: "Inner OCC 点集多边形固定橙色；不表达 object type",
    });
  });

  it("maps the synthetic AEB-T topic to the distinct safety target legend", () => {
    const item = getLegendItemForTopic("safety_aeb_targets");

    expect(item).toEqual({
      category: "安全告警",
      label: "AEB-T 安全目标",
      color: {
        kind: "categorical",
        entries: [
          {
            label: "AEB-T 警示标签",
            shape: "aebText",
            color: colorToCss(AEB_LABEL_COLOR),
            description: "红色文字、白色底板、黑色描边",
          },
          { kind: "header", label: "关联 safety topic 的 em_obstacle[1]、[3]、[5]（零基）" },
        ],
      },
      topicName: "safety_aeb_targets",
      description:
        "AEB-T 安全目标：红字、白底、黑色描边；以 safety topic 的零基下标 1、3、5 的 ID 关联普通 EM 障碍物",
    });
  });

  it("maps the front 4D radar topic to its radar legend", () => {
    const item = getLegendItemForTopic("/data_interface/sensor/front_4d_radar");

    expect(item.category).toBe("雷达");
    expect(item.label).toBe("Front 4D Radar");
    expect(item.color.kind).toBe("categorical");
    const entries = item.color.kind === "categorical" ? item.color.entries : [];
    const entryLabels = entries.map((entry) => entry.label);
    expect(entryLabels).toEqual([
      "动静配色（相对速度 + 自车速度）",
      "静止目标（绝对速度 ≤ 0.5 m/s）",
      "运动目标（绝对速度 > 0.5 m/s）",
      "空心=可穿越 / 实心=不可穿越",
      "可穿越（overridable/passable）：空心",
      "不可穿越：实心",
      "其余类型（颜色随动静变化）",
      "障碍物（obstacle）：实心菱形",
      "卡车（truck）：感知尺寸外框",
      "车辆（car）：感知尺寸外框",
      "摩托车（motorcycle）：PNC 图标",
      "行人（pedestrian）：PNC 图标",
      "多径/其他/未知：实心圆",
      "绝对速度箭头（仅运动目标）",
      "目标标签（4D_ID_类型_横向_纵向）",
    ]);
    expect(entries.map((entry) => ("shape" in entry ? entry.shape : undefined))).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      "radarPassable",
      "radarSolid",
      undefined,
      "radarObstacle",
      "radarBox",
      "radarBox",
      "radarMotorcycle",
      "radarPedestrian",
      "radarUnknown",
      undefined,
      "text",
    ]);
  });
});
