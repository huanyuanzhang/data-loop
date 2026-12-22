// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// tf2_msgs.msg.TFMessage → foxglove.FrameTransforms

import type { RegisterMessageConverterArgs } from "@lichtblick/suite";
import { getEffectiveEmbeddedTime } from "@lichtblick/suite-base/util/messageTime";

type Obj = Record<string, unknown>;

export const tfConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "tf2_msgs.msg.TFMessage",
  toSchemaName: "foxglove.FrameTransforms",
  converter(msg: unknown, event) {
    const m = msg as Obj;
    const transforms = (m.transforms as Obj[] | undefined) ?? [];
    return {
      transforms: transforms.map((ts) => {
        const header = ts.header as Obj | undefined;
        const transform = ts.transform as Obj | undefined;
        const translation = (transform?.translation as Obj | undefined) ?? {};
        const rotation = (transform?.rotation as Obj | undefined) ?? {};
        return {
          timestamp: getEffectiveEmbeddedTime(event, header?.stamp),
          parent_frame_id: (header?.frame_id as string | undefined) ?? "",
          child_frame_id: (ts.child_frame_id as string | undefined) ?? "",
          translation: {
            x: (translation.x ?? 0) as number,
            y: (translation.y ?? 0) as number,
            z: (translation.z ?? 0) as number,
          },
          rotation: {
            x: (rotation.x ?? 0) as number,
            y: (rotation.y ?? 0) as number,
            z: (rotation.z ?? 0) as number,
            w: (rotation.w ?? 1) as number,
          },
        };
      }),
    };
  },
};
