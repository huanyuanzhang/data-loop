// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件负责装配当前能力域的状态与动作，并把它们注入到下游 React 组件树。

import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Link,
} from "@mui/material";
import { useTranslation } from "react-i18next";

import isDesktopApp from "@lichtblick/suite-base/util/isDesktopApp";

type Props = {
  isDesktop?: boolean;
  onClose: () => void;
  onUpgrade?: () => void;
};

/** IncompatibleLayoutVersionAlert React 组件 */
export function IncompatibleLayoutVersionAlert(props: Props): React.JSX.Element {
  const { isDesktop, onClose, onUpgrade } = props;
  const { t } = useTranslation("incompatibleLayoutVersion");

  const showDesktopText = isDesktop ?? isDesktopApp();
  const upgradeMode = onUpgrade != undefined;

  return (
    <Dialog open onClose={onClose}>
      <DialogTitle>{upgradeMode ? t("upgradeTitle") : t("title")}</DialogTitle>
      <DialogContent>
        {upgradeMode && <DialogContentText>{t("upgradeText")}</DialogContentText>}
        {!upgradeMode && showDesktopText && (
          <DialogContentText>
            {t("desktopText")}
            <Link target="_blank" href="https://foxglove.dev/download">
              https://foxglove.dev/download
            </Link>
            .
          </DialogContentText>
        )}
        {!upgradeMode && !showDesktopText && <DialogContentText>{t("webText")}</DialogContentText>}
      </DialogContent>
      <DialogActions>
        {upgradeMode ? (
          <>
            <Button onClick={onClose}>{t("keepButton")}</Button>
            <Button onClick={onUpgrade} variant="contained">
              {t("upgradeButton")}
            </Button>
          </>
        ) : (
          <Button onClick={onClose} variant="contained">
            OK
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
