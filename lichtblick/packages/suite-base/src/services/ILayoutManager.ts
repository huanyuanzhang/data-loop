// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件承载不适合放进组件的服务层逻辑，负责当前能力域的副作用、适配或同步行为。

import EventEmitter from "eventemitter3";

import { LayoutID } from "@lichtblick/suite-base/context/CurrentLayoutContext";
import { LayoutData } from "@lichtblick/suite-base/context/CurrentLayoutContext/actions";
import { Layout, LayoutPermission } from "@lichtblick/suite-base/services/ILayoutStorage";

/** LayoutManagerChangeEvent 类型 */
export type LayoutManagerChangeEvent =
  | { type: "delete"; updatedLayout?: undefined; layoutId: LayoutID }
  | { type: "change" | "revert"; updatedLayout: Layout | undefined };

/** LayoutManagerEventTypes 类型 */
export type LayoutManagerEventTypes = {
  /**
   * Called when change has occurred to layouts and user interface should be updated.
   * If particular layout was updated, its data will be passed in event.
   */
  change: (event: LayoutManagerChangeEvent) => void;

  /** Called when layout manager starts or stops asynchronous activity.  */
  busychange: () => void;

  /** Called when layout manager goes online or offline.  */
  onlinechange: () => void;

  /** Called when error state of layout manager changes. */
  errorchange: () => void;
};

/** SetOnlineProps 属性类型 */
export type SetOnlineProps = {
  online: boolean;
};

/**
 * Layout 管理器 is high-level interface on top of raw layout storage which maps more closely
 * to actions user can take in application.
 * @see LayoutManager concrete implementation
 */
export interface ILayoutManager {
  /** 指示permissions other than "CREATOR_WRITE" are supported. */
  readonly supportsSharing: boolean;

  /** 指示layout manager is currently performing async operation. */
  readonly isOnline: boolean;

  /** 指示error state of layout manager, if any. */
  readonly error: undefined | Error;

  /** 指示layout manager is currently performing async operation. */
  isBusy: () => boolean;

  /**
   * Inform layout manager whether it is online or offline (and remote requests may be expected to fail).
   */
  setOnline({ online }: SetOnlineProps): void;

  /**
   * 更新 layout manager's error state.
   */
  setError(error: undefined | Error): void;

  on<E extends EventEmitter.EventNames<LayoutManagerEventTypes>>(
    name: E,
    listener: EventEmitter.EventListener<LayoutManagerEventTypes, E>,
  ): void;
  off<E extends EventEmitter.EventNames<LayoutManagerEventTypes>>(
    name: E,
    listener: EventEmitter.EventListener<LayoutManagerEventTypes, E>,
  ): void;

  getLayouts(): Promise<readonly Layout[]>;

  getLayout(id: LayoutID): Promise<Layout | undefined>;

  saveNewLayout(params: {
    name: string;
    data: LayoutData;
    permission: LayoutPermission;
    bagName?: string;
  }): Promise<Layout>;

  /**
   * Persist changes to user's edited copy of this layout.
   *
   * @note If layout has not been edited before, returned layout's id may be different from
   * input id.
   */
  updateLayout(params: { id: LayoutID; name?: string; data?: LayoutData }): Promise<Layout>;

  deleteLayout(params: { id: LayoutID }): Promise<void>;

  /** 保存 local changes so they override baseline. */
  overwriteLayout(params: { id: LayoutID }): Promise<Layout>;

  /** Revert this layout to baseline. */
  revertLayout(params: { id: LayoutID }): Promise<Layout>;

  /** Transfer shared layout's working changes into new personal layout. */
  makePersonalCopy(params: { id: LayoutID; name: string }): Promise<Layout>;
}
