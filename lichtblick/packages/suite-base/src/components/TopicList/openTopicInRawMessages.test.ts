// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { openTopicInRawMessages } from "./openTopicInRawMessages";

describe("openTopicInRawMessages", () => {
  it("updates the visible raw message panel", () => {
    const addPanel = jest.fn();
    const savePanelConfigs = jest.fn();

    openTopicInRawMessages({
      topicName: "/camera/image",
      configById: { "RawMessages!abc": {} },
      layout: "RawMessages!abc",
      addPanel,
      savePanelConfigs,
    });

    expect(savePanelConfigs).toHaveBeenCalledWith({
      configs: [
        {
          id: "RawMessages!abc",
          config: { topicPath: "/camera/image", expansion: "none" },
        },
      ],
    });
    expect(addPanel).not.toHaveBeenCalled();
  });

  it("adds a raw message panel when the layout has none", () => {
    const addPanel = jest.fn();
    const savePanelConfigs = jest.fn();

    openTopicInRawMessages({
      topicName: "/imu/data",
      configById: {},
      layout: "SomePanel!abc",
      addPanel,
      savePanelConfigs,
    });

    expect(addPanel).toHaveBeenCalledWith({
      id: expect.stringMatching(/^RawMessages!/),
      config: { topicPath: "/imu/data", expansion: "none" },
    });
    expect(savePanelConfigs).not.toHaveBeenCalled();
  });
});
