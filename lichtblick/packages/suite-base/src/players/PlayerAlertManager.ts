// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { PlayerAlert } from "@lichtblick/suite-base/players/types";

/**
 * 按 ID 管理播放器告警，并尽量复用 alerts 数组引用，
 * 这样上游可以通过引用变化判断是否需要重新处理告警。
 */
export default class PlayerAlertManager {
  #alertsById = new Map<string, PlayerAlert>();
  #alerts?: PlayerAlert[];

  /**
   * 读取当前告警快照；只要集合未变，就返回同一个数组实例。
   */
  public alerts(): PlayerAlert[] {
    return (this.#alerts ??= Array.from(this.#alertsById.values()));
  }

  public addAlert(id: string, alert: PlayerAlert): void {
    console[alert.severity].call(console, "Player alert", id, alert);
    this.#alertsById.set(id, alert);
    this.#alerts = undefined;
  }

  public hasAlert(id: string): boolean {
    return this.#alertsById.has(id);
  }

  public removeAlert(id: string): boolean {
    const changed = this.#alertsById.delete(id);
    if (changed) {
      this.#alerts = undefined;
    }
    return changed;
  }

  public removeAlerts(predicate: (id: string, alert: PlayerAlert) => boolean): boolean {
    let changed = false;
    for (const [id, alert] of this.#alertsById) {
      if (predicate(id, alert)) {
        if (this.#alertsById.delete(id)) {
          changed = true;
        }
      }
    }
    if (changed) {
      this.#alerts = undefined;
    }
    return changed;
  }

  public clear(): void {
    this.#alertsById.clear();
    this.#alerts = undefined;
  }
}
