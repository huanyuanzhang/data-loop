// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import type { MessageEvent } from "@lichtblick/suite";

import {
  EMPTY_LEGACY_OVERLAY_RUNTIME_STATE,
  INFO_OVERLAY_TOPIC_ALIASES,
  buildLegacyInfoOverlayLines,
  buildLegacyInfoOverlayValue,
  getLegacyInfoOverlayColor,
  updateLegacyOverlayRuntimeState,
} from "./legacyInfoOverlay";

function safetyMessages(topic: string, riskLevel: number): Readonly<Record<string, MessageEvent>> {
  return {
    [topic]: { message: { risk_level: riskLevel } } as unknown as MessageEvent,
  };
}

function guardianMessages(alarms: object, control: object): Readonly<Record<string, MessageEvent>> {
  return {
    "/pnc/safety_guardian": { message: { alarms, control } } as unknown as MessageEvent,
  };
}

describe("getLegacyInfoOverlayColor", () => {
  it("matches the safety control colors", () => {
    expect(
      getLegacyInfoOverlayColor(
        INFO_OVERLAY_TOPIC_ALIASES.safetyControl,
        safetyMessages("/pnc/safety_control", 0),
      ),
    ).toBe("#90a4ae");
    expect(
      getLegacyInfoOverlayColor(
        INFO_OVERLAY_TOPIC_ALIASES.safetyControl,
        safetyMessages("/pnc/safety_control", 1),
      ),
    ).toBe("#ff0000");
  });

  it("matches the safety monitor colors", () => {
    expect(
      getLegacyInfoOverlayColor(
        INFO_OVERLAY_TOPIC_ALIASES.safetyMonitor,
        safetyMessages("/pnc/safety_monitor", 0),
      ),
    ).toBe("#90a4ae");
    expect(
      getLegacyInfoOverlayColor(
        INFO_OVERLAY_TOPIC_ALIASES.safetyMonitor,
        safetyMessages("/pnc/safety_monitor", 1),
      ),
    ).toBe("#ff8000");
  });

  it("colors the safety guardian alarm and control cards by flags", () => {
    expect(
      getLegacyInfoOverlayColor(
        INFO_OVERLAY_TOPIC_ALIASES.safetyGuardianAlarm,
        guardianMessages({}, {}),
      ),
    ).toBe("#90a4ae");
    expect(
      getLegacyInfoOverlayColor(
        INFO_OVERLAY_TOPIC_ALIASES.safetyGuardianControl,
        guardianMessages({}, {}),
      ),
    ).toBe("#90a4ae");
    // 任一报警置 1 → 橙色（两张卡片同色）
    expect(
      getLegacyInfoOverlayColor(
        INFO_OVERLAY_TOPIC_ALIASES.safetyGuardianAlarm,
        guardianMessages({ front_veh_collision_warn: true }, {}),
      ),
    ).toBe("#ff8000");
    expect(
      getLegacyInfoOverlayColor(
        INFO_OVERLAY_TOPIC_ALIASES.safetyGuardianControl,
        guardianMessages({ front_veh_collision_warn: true }, {}),
      ),
    ).toBe("#ff8000");
    // 旧 schema 中的激活字段也按实际消息字段触发报警颜色。
    expect(
      getLegacyInfoOverlayColor(
        INFO_OVERLAY_TOPIC_ALIASES.safetyGuardianAlarm,
        guardianMessages({ side_vru_warning: true }, {}),
      ),
    ).toBe("#ff8000");
    // 紧急制动/转向置 1 → 红色（优先于报警）
    expect(
      getLegacyInfoOverlayColor(
        INFO_OVERLAY_TOPIC_ALIASES.safetyGuardianAlarm,
        guardianMessages({ front_veh_collision_warn: true }, { emergency_brake_required: true }),
      ),
    ).toBe("#ff0000");
    expect(
      getLegacyInfoOverlayColor(
        INFO_OVERLAY_TOPIC_ALIASES.safetyGuardianControl,
        guardianMessages({}, { emergency_steering_required: true }),
      ),
    ).toBe("#ff0000");
  });

  it("returns no override for non-safety or missing topics", () => {
    expect(getLegacyInfoOverlayColor(INFO_OVERLAY_TOPIC_ALIASES.control, {})).toBeUndefined();
    expect(getLegacyInfoOverlayColor(INFO_OVERLAY_TOPIC_ALIASES.safetyControl, {})).toBeUndefined();
  });
});

describe("buildLegacyInfoOverlayValue", () => {
  it("includes the RViz safety control title", () => {
    const value = buildLegacyInfoOverlayValue(
      INFO_OVERLAY_TOPIC_ALIASES.safetyControl,
      {
        "/pnc/safety_control": {
          message: {
            header: { seq: 1 },
            risk_type: 0,
            risk_level: 0,
            emergency_brake_required: false,
            decelerate: 0,
            emergency_steering_required: false,
            steering: 0,
            error_code: 0,
            safety_control_debug: {
              target_obstacle_id: 9999,
              current_distance: 0,
              d_min: 0,
              reserved_8: 12.34,
              reserved_9: -5.67,
              aes_lon_distance_buffer: 1.25,
              aes_lat_distance_buffer: 2.5,
              aeb_lon_distance_buffer: 3.75,
            },
          },
        } as unknown as MessageEvent,
      },
      EMPTY_LEGACY_OVERLAY_RUNTIME_STATE,
    );

    expect(value?.split("\n")[0]).toBe("SafetyControlInfo:");
    expect(value).toContain("ltcp_obs_x: 12.34");
    expect(value).toContain("ltcp_obs_y: -5.67");
    expect(value).toContain("aes_lon_distance_buffer: 1.25");
    expect(value).toContain("aes_lat_distance_buffer: 2.50");
    expect(value).toContain("aeb_lon_distance_buffer: 3.75");
  });

  it("builds the safety guardian alarm column from active message fields", () => {
    const value = buildLegacyInfoOverlayValue(
      INFO_OVERLAY_TOPIC_ALIASES.safetyGuardianAlarm,
      guardianMessages(
        {
          front_veh_collision_warn: true,
          rear_fast_approach_veh_warn: true,
          side_vru_warning: true,
          reserved_3: 1,
          reserved_5: false,
        },
        {},
      ),
      EMPTY_LEGACY_OVERLAY_RUNTIME_STATE,
    );

    const lines = value?.split("\n") ?? [];
    expect(lines).toEqual([
      "front_veh_collision_warn: 1",
      "rear_fast_approach_veh_warn: 1",
      "side_vru_warning: 1",
      "reserved_3: 1",
    ]);
    expect(value).toContain("front_veh_collision_warn: 1");
    expect(value).toContain("rear_fast_approach_veh_warn: 1");
    expect(value).toContain("side_vru_warning: 1");
    expect(value).toContain("reserved_3: 1");
    expect(value).not.toContain("reserved_5");
    expect(value).not.toContain("reserved_1");
  });

  it("shows the empty state when no safety guardian alarm is active", () => {
    const value = buildLegacyInfoOverlayValue(
      INFO_OVERLAY_TOPIC_ALIASES.safetyGuardianAlarm,
      guardianMessages({}, {}),
      EMPTY_LEGACY_OVERLAY_RUNTIME_STATE,
    );

    expect(value).toBe("没有激活项");
  });

  it("builds the safety guardian control column with one field per line", () => {
    const value = buildLegacyInfoOverlayValue(
      INFO_OVERLAY_TOPIC_ALIASES.safetyGuardianControl,
      guardianMessages(
        {},
        {
          emergency_brake_required: false,
          emergency_steering_required: true,
          decelerate: 1.5,
          steering: -0.25,
        },
      ),
      EMPTY_LEGACY_OVERLAY_RUNTIME_STATE,
    );

    const lines = value?.split("\n") ?? [];
    expect(lines).toHaveLength(4);
    expect(value).toContain("emergency_brake_required: 0");
    expect(value).toContain("emergency_steering_required: 1");
    expect(value).toContain("decelerate: 1.50");
    expect(value).toContain("steering: -0.25");
  });
});

function msg(message: object, receiveSec = 999): MessageEvent {
  return {
    message,
    receiveTime: { sec: receiveSec, nsec: 0 },
  } as unknown as MessageEvent;
}

function lineColor(
  topic: string,
  messages: Readonly<Record<string, MessageEvent>>,
  prefix: string,
  state = EMPTY_LEGACY_OVERLAY_RUNTIME_STATE,
): string | undefined {
  const line = buildLegacyInfoOverlayLines(topic, messages, state)?.find((l) =>
    l.text.startsWith(prefix),
  );
  return line?.color;
}

describe("legacy overlay 行级标色", () => {
  const control = (over: object = {}) =>
    ({
      "/pnc/control": msg({
        common_header: { timestamp_sec: 100 },
        acceleration: -1.2,
        parking_brake: 1,
        steering: 85,
        debug: { lateral_debug: { steering_offset: 6.4 }, mpc_sl_debug: {} },
        vehicle_mass: 18000,
        ...over,
      }),
      "/localization/output": msg({ common_header: { timestamp_sec: 100.05 } }),
      "/data_interface/chassis/chassis_info": msg({ steer_angle_actual: (80 * Math.PI) / 180 }),
      "/data_interface/chassis/vehicle_body": msg({ vehicle_mass_kg: 12000 }),
    }) as Readonly<Record<string, MessageEvent>>;

  it("control: accel<0 橙、EPB=1 红、转角>70 红、offset>3 红、massΔ>5t 红", () => {
    const msgs = control();
    expect(lineColor(INFO_OVERLAY_TOPIC_ALIASES.control, msgs, "accelerate")).toBe("#ff8000");
    expect(lineColor(INFO_OVERLAY_TOPIC_ALIASES.control, msgs, "EPB brake")).toBe("#ff0000");
    expect(lineColor(INFO_OVERLAY_TOPIC_ALIASES.control, msgs, "steering:")).toBe("#ff0000");
    expect(lineColor(INFO_OVERLAY_TOPIC_ALIASES.control, msgs, "steering_actual")).toBe("#ff0000");
    expect(lineColor(INFO_OVERLAY_TOPIC_ALIASES.control, msgs, "steering offset")).toBe("#ff0000");
    expect(lineColor(INFO_OVERLAY_TOPIC_ALIASES.control, msgs, "estimated mass:")).toBe("#ff0000");
  });

  it("control: 正常值不着色", () => {
    const msgs = control({
      acceleration: 0.5,
      parking_brake: 2,
      steering: 40,
      debug: { lateral_debug: { steering_offset: 2 }, mpc_sl_debug: {} },
      vehicle_mass: 13000,
    });
    expect(lineColor(INFO_OVERLAY_TOPIC_ALIASES.control, msgs, "accelerate")).toBeUndefined();
    expect(lineColor(INFO_OVERLAY_TOPIC_ALIASES.control, msgs, "EPB brake")).toBeUndefined();
    expect(lineColor(INFO_OVERLAY_TOPIC_ALIASES.control, msgs, "steering:")).toBeUndefined();
    expect(lineColor(INFO_OVERLAY_TOPIC_ALIASES.control, msgs, "estimated mass:")).toBeUndefined();
  });

  it("planning: IPTS NULL 红 / MRC 橙、EPB TRUE 红 FALSE 无、lat_shift 非NONE 橙", () => {
    const base = {
      "/localization/output": msg({
        common_header: { timestamp_sec: 100 },
        local_localize_result: { velocity_in_vehicle: { x: 20 } },
      }),
    };
    const planMsg = (p: object) =>
      ({
        "/pnc/planning": msg({ common_header: { timestamp_sec: 100 }, ...p }),
        ...base,
      }) as Readonly<Record<string, MessageEvent>>;
    expect(
      lineColor(
        INFO_OVERLAY_TOPIC_ALIASES.planning,
        planMsg({ ipts_function_mode: 0 }),
        "IPTS_function_mode",
      ),
    ).toBe("#ff0000");
    expect(
      lineColor(
        INFO_OVERLAY_TOPIC_ALIASES.planning,
        planMsg({ ipts_function_mode: 4 }),
        "IPTS_function_mode",
      ),
    ).toBe("#ff8000");
    expect(
      lineColor(
        INFO_OVERLAY_TOPIC_ALIASES.planning,
        planMsg({ ipts_function_mode: 2 }),
        "IPTS_function_mode",
      ),
    ).toBeUndefined();
    expect(
      lineColor(INFO_OVERLAY_TOPIC_ALIASES.planning, planMsg({ epb_request: 1 }), "EPB:"),
    ).toBe("#ff0000");
    expect(
      lineColor(INFO_OVERLAY_TOPIC_ALIASES.planning, planMsg({ epb_request: 2 }), "EPB:"),
    ).toBeUndefined();
    expect(
      lineColor(INFO_OVERLAY_TOPIC_ALIASES.planning, planMsg({ epb_request: 0 }), "EPB:"),
    ).toBe("#ff8000");
    expect(
      lineColor(
        INFO_OVERLAY_TOPIC_ALIASES.planning,
        planMsg({ lateral_shift_obstacle: { direction: 2 } }),
        "lat_shift",
      ),
    ).toBe("#ff8000");
  });

  it("planning: 编队 inter dist 过近<4m 红、过远>30m 橙、区间内不判定", () => {
    const base = {
      "/localization/output": msg({
        common_header: { timestamp_sec: 100 },
        local_localize_result: { velocity_in_vehicle: { x: 20 } },
      }),
    };
    const planMsg = (dist: number) =>
      ({
        "/pnc/planning": msg({
          common_header: { timestamp_sec: 100 },
          pattern_type: 1,
          join_platoon_status: { front_bumper_distance: dist },
        }),
        ...base,
      }) as Readonly<Record<string, MessageEvent>>;
    expect(lineColor(INFO_OVERLAY_TOPIC_ALIASES.planning, planMsg(3.9), "THW:")).toBe("#ff0000");
    expect(lineColor(INFO_OVERLAY_TOPIC_ALIASES.planning, planMsg(4.5), "THW:")).toBeUndefined();
    expect(lineColor(INFO_OVERLAY_TOPIC_ALIASES.planning, planMsg(28), "THW:")).toBeUndefined();
    expect(lineColor(INFO_OVERLAY_TOPIC_ALIASES.planning, planMsg(31), "THW:")).toBe("#ff8000");
  });

  it("chassis: a<0 橙、HNP 枚举名+色、emlane 非hdmap 橙 / 冻结红", () => {
    let state = updateLegacyOverlayRuntimeState(EMPTY_LEGACY_OVERLAY_RUNTIME_STATE, {
      "/localization/output": msg({
        common_header: { timestamp_sec: 99.9 },
        local_localize_result: { position: { x: 99.9, y: 0 } },
      }),
    });
    const chassis = (hnp: number, emLanes: object) =>
      ({
        "/localization/output": msg({
          common_header: { timestamp_sec: 100 },
          local_localize_result: {
            position: { x: 100, y: 0 },
            velocity_in_vehicle: { x: 10 },
            linear_acceleration_in_vehicle: { x: -0.8 },
          },
          global_localize_state: 10,
        }),
        "/data_interface/chassis/vehicle_body": msg({ hnp_work_status: hnp }),
        "/perception/em/lanes": msg(emLanes),
      }) as Readonly<Record<string, MessageEvent>>;
    state = updateLegacyOverlayRuntimeState(
      state,
      chassis(7, {
        common_header: { common_frame_id: "hdmap", sequence_num: 5, timestamp_sec: 100 },
      }),
    );
    expect(
      lineColor(
        INFO_OVERLAY_TOPIC_ALIASES.chassis,
        chassis(7, { common_header: { common_frame_id: "hdmap", timestamp_sec: 100 } }),
        "v:",
        state,
      ),
    ).toBe("#ff8000");
    const hnpLines = buildLegacyInfoOverlayLines(
      INFO_OVERLAY_TOPIC_ALIASES.chassis,
      chassis(7, { common_header: { common_frame_id: "hdmap", timestamp_sec: 100 } }),
      state,
    )!;
    const hnp = hnpLines.find((l) => l.text.startsWith("HNP status"))!;
    expect(hnp.text).toBe("HNP status: 7 (HNP_FAILURE)");
    expect(hnp.color).toBe("#ff0000");
    // 非 hdmap 但新鲜 → 橙
    expect(
      lineColor(
        INFO_OVERLAY_TOPIC_ALIASES.chassis,
        chassis(3, { common_header: { common_frame_id: "sim", timestamp_sec: 99.9 } }),
        "Emlane source",
        state,
      ),
    ).toBe("#ff8000");
    // 冻结（5s 无更新）→ 红优先
    expect(
      lineColor(
        INFO_OVERLAY_TOPIC_ALIASES.chassis,
        chassis(3, { common_header: { common_frame_id: "sim", timestamp_sec: 95 } }),
        "Emlane source",
        state,
      ),
    ).toBe("#ff0000");
  });

  it("pub delay 以最近 localization 数据时间为基准，缺 localization 显示 —", () => {
    const lines = buildLegacyInfoOverlayLines(
      INFO_OVERLAY_TOPIC_ALIASES.control,
      control(),
      EMPTY_LEGACY_OVERLAY_RUNTIME_STATE,
    )!;
    expect(lines.find((l) => l.text.startsWith("control timestamp"))!.text).toContain(
      "pub delay: 50ms)",
    );
    const noLoc = buildLegacyInfoOverlayLines(
      INFO_OVERLAY_TOPIC_ALIASES.control,
      {
        "/pnc/control": msg({ common_header: { timestamp_sec: 100 }, debug: { mpc_sl_debug: {} } }),
      },
      EMPTY_LEGACY_OVERLAY_RUNTIME_STATE,
    )!;
    expect(noLoc.find((l) => l.text.startsWith("control timestamp"))!.text).toContain(
      "pub delay: —)",
    );
  });
});
