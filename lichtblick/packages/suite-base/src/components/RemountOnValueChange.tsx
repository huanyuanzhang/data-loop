// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { PropsWithChildren, useCallback } from "react";

/**
 * RemountOnValueChange will unmount and remount children when _value_ changes.
 * This is used when you want to "reset" 组件 tree for specific value change.
 *
 * 注意： Use sparingly and prefer hook dependencies to manage state updates. This should be a
 * last resort nuclear option when you think that entire subtree should be purged.
 */
export default function RemountOnValueChange(
  props: PropsWithChildren<{ value: unknown }>,
): React.JSX.Element {
  // When value changes, useCallback will create new 组件 by returning new
  // function instance. Since this is completely new 组件 it will remount its entire tree.
  const Parent = useCallback(
    ({ children }: PropsWithChildren) => {
      void props.value; // to suppress eslint complaining about the value in the deps list
      return <>{children}</>;
    },
    [props.value],
  );

  return <Parent>{props.children}</Parent>;
}
