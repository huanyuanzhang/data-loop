import { calibrationConverter } from "./calibrationConverter";

describe("calibrationConverter", () => {
  it("passes through real extrinsics for all sensors", () => {
    const result = calibrationConverter.converter(
      {
        header: {
          common_frame_id: "vehicle",
          stamp: { sec: 12, nsec: 34 },
        },
        transforms: [
          {
            frame_id: "front_lidar",
            x: 1,
            y: 2,
            z: 3,
            yaw: Math.PI / 2,
            pitch: 0,
            roll: 0,
          },
          {
            frame_id: "front_camera",
            x: 4,
            y: 5,
            z: 6,
            yaw: 0,
            pitch: 0,
            roll: 0,
          },
        ],
      },
      {
        topic: "/sensorparams",
        schemaName: "calibration_msgs.msg.TransForms",
        receiveTime: { sec: 99, nsec: 88 },
        message: undefined,
        sizeInBytes: 0,
      },
    ) as {
      transforms: Array<{
        timestamp: { sec: number; nsec: number };
        parent_frame_id: string;
        child_frame_id: string;
        translation: { x: number; y: number; z: number };
        rotation: { x: number; y: number; z: number; w: number };
      }>;
    };

    expect(result.transforms).toHaveLength(2);
    expect(result.transforms[0]).toEqual({
      timestamp: { sec: 12, nsec: 34 },
      parent_frame_id: "vehicle",
      child_frame_id: "front_lidar",
      translation: { x: 1, y: 2, z: 3 },
      rotation: { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 },
    });
    expect(result.transforms[1]).toEqual({
      timestamp: { sec: 12, nsec: 34 },
      parent_frame_id: "vehicle",
      child_frame_id: "front_camera",
      translation: { x: 4, y: 5, z: 6 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
    });
  });

  it("falls back to receiveTime and vehicle when header metadata is missing", () => {
    const result = calibrationConverter.converter(
      {
        transforms: [{ frame_id: "rear_radar" }],
      },
      {
        topic: "/sensorparams",
        schemaName: "calibration_msgs.msg.TransForms",
        receiveTime: { sec: 7, nsec: 8 },
        message: undefined,
        sizeInBytes: 0,
      },
    ) as {
      transforms: Array<{
        timestamp: { sec: number; nsec: number };
        parent_frame_id: string;
        child_frame_id: string;
        translation: { x: number; y: number; z: number };
        rotation: { x: number; y: number; z: number; w: number };
      }>;
    };

    expect(result.transforms).toEqual([
      {
        timestamp: { sec: 7, nsec: 8 },
        parent_frame_id: "vehicle",
        child_frame_id: "rear_radar",
        translation: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0, w: 1 },
      },
    ]);
  });
});
