// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import * as _ from "lodash-es";
import { useSnackbar } from "notistack";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { getNodeAtPath } from "react-mosaic-component";
import { useAsync, useAsyncFn, useMountedState } from "react-use";
import shallowequal from "shallowequal";
import { v4 as uuidv4 } from "uuid";

import { useShallowMemo } from "@lichtblick/hooks";
import Logger from "@lichtblick/log";
import { VariableValue } from "@lichtblick/suite";
import { useAnalytics } from "@lichtblick/suite-base/context/AnalyticsContext";
import { useAppParameters } from "@lichtblick/suite-base/context/AppParametersContext";
import CurrentLayoutContext, {
  ICurrentLayout,
  LayoutData,
  LayoutID,
  LayoutState,
} from "@lichtblick/suite-base/context/CurrentLayoutContext";
import {
  AddPanelPayload,
  ChangePanelLayoutPayload,
  ClosePanelPayload,
  CreateTabPanelPayload,
  DropPanelPayload,
  EndDragPayload,
  MoveTabPayload,
  PanelsActions,
  SaveConfigsPayload,
  SplitPanelPayload,
  StartDragPayload,
  SwapPanelPayload,
} from "@lichtblick/suite-base/context/CurrentLayoutContext/actions";
import { useLayoutManager } from "@lichtblick/suite-base/context/LayoutManagerContext";
import { useUserProfileStorage } from "@lichtblick/suite-base/context/UserProfileStorageContext";
import { getBuiltin } from "@lichtblick/suite-base/panels";
import {
  BUSY_POLLING_INTERVAL_MS,
  BUSY_POLLING_TIMEOUT_MS,
  MAX_SUPPORTED_LAYOUT_VERSION,
  ORG_PERMISSION_PREFIX,
} from "@lichtblick/suite-base/providers/CurrentLayoutProvider/constants";
import { defaultLayout } from "@lichtblick/suite-base/providers/CurrentLayoutProvider/defaultLayout";
import useUpdateSharedPanelState from "@lichtblick/suite-base/providers/CurrentLayoutProvider/hooks/useUpdateSharedPanelState";
import { loadDefaultLayouts } from "@lichtblick/suite-base/providers/CurrentLayoutProvider/loadDefaultLayouts";
import panelsReducer from "@lichtblick/suite-base/providers/CurrentLayoutProvider/reducers";
import { AppEvent } from "@lichtblick/suite-base/services/IAnalytics";
import { LayoutLoader } from "@lichtblick/suite-base/services/ILayoutLoader";
import { LayoutManagerEventTypes } from "@lichtblick/suite-base/services/ILayoutManager";
import { PanelConfig, PlaybackConfig, UserScripts } from "@lichtblick/suite-base/types/panels";
import { windowAppURLState } from "@lichtblick/suite-base/util/appURLState";
import isDesktopApp from "@lichtblick/suite-base/util/isDesktopApp";
import isHttpsApp from "@lichtblick/suite-base/util/isHttpsApp";
import { getPanelTypeFromId, removePanelTypesFromLayout } from "@lichtblick/suite-base/util/layout";

import { IncompatibleLayoutVersionAlert } from "./IncompatibleLayoutVersionAlert";

const log = Logger.getLogger(__filename);

async function loadBundledDefaultLayout(
  hiddenPanelTypes: ReadonlySet<string>,
): Promise<LayoutData> {
  const sanitizeForPlatform = (layout: LayoutData): LayoutData =>
    hiddenPanelTypes.size === 0 ? layout : removePanelTypesFromLayout(layout, hiddenPanelTypes);

  try {
    const resp = await fetch("./autodrive-layouts.json", { cache: "no-store" });
    if (resp.ok) {
      return sanitizeForPlatform((await resp.json()) as LayoutData);
    }
  } catch {
    // silently fall through to defaultLayout
  }
  return sanitizeForPlatform(_.cloneDeep(defaultLayout));
}

/**
 * CurrentLayoutProvider 串起布局恢复、面板操作、共享状态裁剪和布局持久化，
 * 是 suite-base 运行时中最核心的布局状态入口之一。
 */
export default function CurrentLayoutProvider({
  children,
  loaders = [],
}: React.PropsWithChildren<{
  loaders?: readonly LayoutLoader[];
}>): React.JSX.Element {
  const { enqueueSnackbar } = useSnackbar();
  const { getUserProfile, setUserProfile } = useUserProfileStorage();
  const layoutManager = useLayoutManager();
  const analytics = useAnalytics();
  const isMounted = useMountedState();

  const { t } = useTranslation("general");
  const { t: tPanels } = useTranslation("panels");

  const hiddenPanelTypes = useMemo(() => {
    const hiddenTypes = new Set<string>();
    for (const panel of getBuiltin(tPanels)) {
      if (
        (!isDesktopApp() && panel.desktopOnly === true) ||
        (isHttpsApp() && panel.hideOnHttps === true)
      ) {
        hiddenTypes.add(panel.type);
      }
    }
    return hiddenTypes;
  }, [tPanels]);

  const appParameters = useAppParameters();

  const [mosaicId] = useState(() => uuidv4());

  const layoutStateListeners = useRef(new Set<(_: LayoutState) => void>());
  const addLayoutStateListener = useCallback((listener: (_: LayoutState) => void) => {
    layoutStateListeners.current.add(listener);
  }, []);
  const removeLayoutStateListener = useCallback((listener: (_: LayoutState) => void) => {
    layoutStateListeners.current.delete(listener);
  }, []);

  const [layoutState, setLayoutStateInternal] = useState<LayoutState>({
    layoutResetCounter: 0,
    selectedLayout: undefined,
  });
  const layoutStateRef = useRef(layoutState);
  const [incompatibleLayoutVersionError, setIncompatibleLayoutVersionError] = useState(false);
  const [upgradeHandler, setUpgradeHandler] = useState<(() => void) | undefined>(undefined);
  // 记录用户已接受的最新布局版本，用于 setLayoutState 中放行已接受的版本
  const acceptedLayoutVersionRef = useRef(0);
  const setLayoutState = useCallback((newState: LayoutState) => {
    const selectedLayout = newState.selectedLayout;
    const sanitizedSelectedLayout =
      hiddenPanelTypes.size > 0 && selectedLayout?.data != undefined
        ? {
            ...selectedLayout,
            data: removePanelTypesFromLayout(selectedLayout.data, hiddenPanelTypes),
          }
        : selectedLayout;
    const nextState: LayoutState = {
      layoutResetCounter: layoutStateRef.current.layoutResetCounter ?? 0,
      ...newState,
      selectedLayout: sanitizedSelectedLayout,
    };
    // 在真正落状态前先拦截高于当前客户端能力的布局版本，避免 UI 落入半加载状态。
    // 但如果用户已接受过 >= 该版本号的升级，则直接放行。
    const layoutVersion = nextState.selectedLayout?.data?.version;
    if (
      layoutVersion != undefined &&
      layoutVersion > MAX_SUPPORTED_LAYOUT_VERSION &&
      layoutVersion > acceptedLayoutVersionRef.current
    ) {
      setIncompatibleLayoutVersionError(true);
      setLayoutStateInternal({
        layoutResetCounter: nextState.layoutResetCounter,
        selectedLayout: undefined,
      });
      return;
    }

    setLayoutStateInternal(nextState);

    // 某些监听器会在当前 render 结束前同步读取最新布局，因此 ref 要先于重渲染更新。
    layoutStateRef.current = nextState;

    for (const listener of [...layoutStateListeners.current]) {
      listener(nextState);
    }
  }, [hiddenPanelTypes]);

  const selectedPanelIds = useRef<readonly string[]>([]);
  const selectedPanelIdsListeners = useRef(new Set<(_: readonly string[]) => void>());
  const addSelectedPanelIdsListener = useCallback((listener: (_: readonly string[]) => void) => {
    selectedPanelIdsListeners.current.add(listener);
  }, []);
  const removeSelectedPanelIdsListener = useCallback((listener: (_: readonly string[]) => void) => {
    selectedPanelIdsListeners.current.delete(listener);
  }, []);

  const getSelectedPanelIds = useCallback(() => selectedPanelIds.current, []);
  const setSelectedPanelIds = useCallback(
    (value: readonly string[] | ((prevState: readonly string[]) => readonly string[])): void => {
      const newValue = typeof value === "function" ? value(selectedPanelIds.current) : value;
      // 仅在选中集合真正变化时广播，避免面板焦点链路产生级联更新。
      if (!shallowequal(newValue, selectedPanelIds.current)) {
        selectedPanelIds.current = newValue;
        for (const listener of [...selectedPanelIdsListeners.current]) {
          listener(selectedPanelIds.current);
        }
      }
    },
    [],
  );

  const [, setSelectedLayoutId] = useAsyncFn(
    async (
      id: LayoutID | undefined,
      { saveToProfile = true }: { saveToProfile?: boolean } = {},
    ) => {
      // 切换布局时先进入 loading 占位态，再异步拉取完整布局，避免沿用旧布局内容。
      if (id == undefined) {
        setLayoutState({ selectedLayout: undefined });
        return;
      }
      try {
        setLayoutState({ selectedLayout: { id, loading: true, data: undefined } });
        const layout = await layoutManager.getLayout(id);

        // 读取 bundled 默认布局版本，用于后续两项判断：
        // 1) 当前布局版本超出 MAX_SUPPORTED_LAYOUT_VERSION 时，能否用 bundled 兜底升级
        // 2) 是否需要提示用户升级到新版默认布局
        let bundledVersion: number | undefined;
        try {
          const resp = await fetch("./autodrive-layouts.json", { cache: "no-store" });
          if (resp.ok) {
            const bundled = (await resp.json()) as LayoutData;
            bundledVersion = bundled.version;
          }
        } catch {
          // silently fall through
        }

        const layoutVersion = layout?.baseline.data.version;
        if (layoutVersion != undefined && layoutVersion > MAX_SUPPORTED_LAYOUT_VERSION) {
          // 检查用户是否已接受过足够新的版本
          const profile = await getUserProfile();
          const acceptedVersion = profile.acceptedDefaultLayoutVersion ?? 0;
          acceptedLayoutVersionRef.current = Math.max(acceptedLayoutVersionRef.current, acceptedVersion);
          if (acceptedVersion >= layoutVersion) {
            // 用户已接受了能处理此布局的版本，直接放行
          } else if (bundledVersion != undefined && bundledVersion >= layoutVersion) {
            // bundled 默认布局版本足够新，走升级提示流程
            setUpgradeHandler(() => () => {
              void (async () => {
                try {
                  const resp2 = await fetch("./autodrive-layouts.json", { cache: "no-store" });
                  if (!resp2.ok) {
                    throw new Error(`HTTP ${resp2.status}`);
                  }
                  const bundled2 = (await resp2.json()) as LayoutData;
                  // 先记录已接受版本，再创建布局并切换，避免 setSelectedLayoutId 再次触发升级检查
                  const newVersion = bundled2.version ?? 0;
                  await setUserProfile({ acceptedDefaultLayoutVersion: newVersion });
                  acceptedLayoutVersionRef.current = Math.max(acceptedLayoutVersionRef.current, newVersion);
                  const newLayout = await layoutManager.saveNewLayout({
                    name: `Default v${bundled2.version ?? MAX_SUPPORTED_LAYOUT_VERSION}`,
                    data: bundled2,
                    permission: "CREATOR_WRITE",
                  });
                  await setSelectedLayoutId(newLayout.id);
                } catch (err) {
                  log.error(`Layout upgrade failed: ${err}`);
                  enqueueSnackbar(
                    `The layout upgrade failed. ${(err as Error).toString()}`,
                    { variant: "error" },
                  );
                } finally {
                  setIncompatibleLayoutVersionError(false);
                  setUpgradeHandler(undefined);
                }
              })();
            });
            setIncompatibleLayoutVersionError(true);
            setLayoutState({ selectedLayout: undefined });
            return;
          } else {
            // 无兼容版本可用，显示纯报错
            setIncompatibleLayoutVersionError(true);
            setUpgradeHandler(undefined);
            setLayoutState({ selectedLayout: undefined });
            return;
          }
        }
        if (!isMounted()) {
          return;
        }
        setIncompatibleLayoutVersionError(false);
        if (layout == undefined) {
          setUpgradeHandler(undefined);
          setLayoutState({ selectedLayout: undefined });
        } else {
          // 用 bundled 版本与用户已接受的版本比较，而不是 MAX_SUPPORTED_LAYOUT_VERSION
          // 这样用户拒绝升级或已升级后，不会在每次启动时重复提示
          const profile = await getUserProfile();
          const acceptedVersion = profile.acceptedDefaultLayoutVersion ?? 0;
          acceptedLayoutVersionRef.current = Math.max(acceptedLayoutVersionRef.current, acceptedVersion);
          const shouldPromptUpgrade =
            bundledVersion != undefined && bundledVersion > acceptedVersion;

          if (shouldPromptUpgrade) {
            setUpgradeHandler(() => () => {
              void (async () => {
                try {
                  const resp = await fetch("./autodrive-layouts.json", { cache: "no-store" });
                  if (!resp.ok) {
                    throw new Error(`HTTP ${resp.status}`);
                  }
                  const bundled = (await resp.json()) as LayoutData;
                  // 先记录已接受版本，避免 setSelectedLayoutId 中的版本检查再次触发升级
                  const newVersion = bundled.version ?? 0;
                  await setUserProfile({ acceptedDefaultLayoutVersion: newVersion });
                  acceptedLayoutVersionRef.current = Math.max(acceptedLayoutVersionRef.current, newVersion);
                  const newLayout = await layoutManager.saveNewLayout({
                    name: `Default v${bundled.version ?? MAX_SUPPORTED_LAYOUT_VERSION}`,
                    data: bundled,
                    permission: "CREATOR_WRITE",
                  });
                  await setSelectedLayoutId(newLayout.id);
                } catch (err) {
                  log.error(`Layout upgrade failed: ${err}`);
                  enqueueSnackbar(
                    `The layout upgrade failed. ${(err as Error).toString()}`,
                    { variant: "error" },
                  );
                } finally {
                  setIncompatibleLayoutVersionError(false);
                  setUpgradeHandler(undefined);
                }
              })();
            });
            setIncompatibleLayoutVersionError(true);
          } else {
            setUpgradeHandler(undefined);
          }

          setLayoutState({
            selectedLayout: {
              loading: false,
              id: layout.id,
              data: layout.working?.data ?? layout.baseline.data,
              name: layout.name,
            },
          });
          if (saveToProfile) {
            // 当前布局 id 会同步回用户资料，供下次启动自动恢复。
            setUserProfile({ currentLayoutId: id }).catch((error: unknown) => {
              console.error(error);
              enqueueSnackbar(
                `The current layout could not be saved. ${(error as Error).toString()}`,
                {
                  variant: "error",
                },
              );
            });
          }
        }
      } catch (error) {
        console.error(error);
        enqueueSnackbar(`The layout could not be loaded. ${error.toString()}`, {
          variant: "error",
        });
        setIncompatibleLayoutVersionError(false);
        setUpgradeHandler(undefined);
        setLayoutState({ selectedLayout: undefined });
      }
    },
    [enqueueSnackbar, isMounted, layoutManager, setLayoutState, setUserProfile, getUserProfile],
  );

  const performAction = useCallback(
    (action: PanelsActions) => {
      // 只有在当前布局完整可写时才接受面板级操作。
      if (
        layoutStateRef.current.selectedLayout?.data == undefined ||
        layoutStateRef.current.selectedLayout.loading === true
      ) {
        return;
      }
      const oldData = layoutStateRef.current.selectedLayout.data;
      const newData = panelsReducer(oldData, action);

      // reducer 没产出新状态时直接短路，避免触发布局持久化和共享状态裁剪。
      if (_.isEqual(oldData, newData)) {
        log.warn("Panel action resulted in identical config:", action);
        return;
      }

      // 共享 panel state 按“仍存在的面板类型”做裁剪，避免脏状态长期挂在布局上。
      const panelTypesInUse = _.uniq(Object.keys(newData.configById).map(getPanelTypeFromId));

      setLayoutState({
        // 丢弃已不在布局中的 panel type 对应共享状态。
        sharedPanelState: _.pick(layoutStateRef.current.sharedPanelState, panelTypesInUse),
        selectedLayout: {
          id: layoutStateRef.current.selectedLayout.id,
          data: newData,
          name: layoutStateRef.current.selectedLayout.name,
          edited: true,
        },
      });
    },
    [setLayoutState],
  );

  /**
   * Changes to layout storage from external user actions need to trigger setLayoutState.
   * Before it was beeing trigged on every change. Now it is triggered only when layout
   * is reverted, otherize it has some toggling issues when resizing panels.
   */
  useEffect(() => {
    const listener: LayoutManagerEventTypes["change"] = (event) => {
      const { updatedLayout } = event;
      if (
        event.type === "revert" &&
        updatedLayout &&
        layoutStateRef.current.selectedLayout &&
        updatedLayout.id === layoutStateRef.current.selectedLayout.id
      ) {
        setLayoutState({
          selectedLayout: {
            loading: false,
            id: updatedLayout.id,
            data: updatedLayout.working?.data ?? updatedLayout.baseline.data,
            name: updatedLayout.name,
          },
        });
      }
    };
    layoutManager.on("change", listener);
    return () => {
      layoutManager.off("change", listener);
    };
  }, [layoutManager, setLayoutState]);

  // Make sure our layout still exists after changes. If not deselect it.
  useEffect(() => {
    const listener: LayoutManagerEventTypes["change"] = async (event) => {
      if (event.type !== "delete" || !layoutStateRef.current.selectedLayout?.id) {
        return;
      }

      if (event.layoutId === layoutStateRef.current.selectedLayout.id) {
        const layouts = await layoutManager.getLayouts();
        await setSelectedLayoutId(layouts[0]?.id);
      }
    };

    layoutManager.on("change", listener);
    return () => {
      layoutManager.off("change", listener);
    };
  }, [enqueueSnackbar, layoutManager, setSelectedLayoutId]);

  // 加载 initial state by re-selecting last selected layout from UserProfile.
  useAsync(async () => {
    // Don't restore layout if there's one specified in app state url.
    if (windowAppURLState()?.layoutId) {
      return;
    }

    // For some reason, this needs to go before setSelectedLayoutId, probably some initialization
    const { currentLayoutId } = await getUserProfile();

    // Try to load default layouts, before checking to add fallback "Default".
    await loadDefaultLayouts(layoutManager, loaders);

    // Wait for layout manager to finish any ongoing operations (e.g. fetching remote layouts)
    if (layoutManager.isBusy()) {
      await new Promise<void>((resolve) => {
        const startTime = Date.now();

        const checkBusy = () => {
          const elapsed = Date.now() - startTime;

          if (!layoutManager.isBusy()) {
            resolve();
          } else if (elapsed >= BUSY_POLLING_TIMEOUT_MS) {
            console.warn(
              `CurrentLayoutProvider: timeout after ${BUSY_POLLING_TIMEOUT_MS}ms, continuing anyway`,
            );
            resolve();
          } else {
            setTimeout(checkBusy, BUSY_POLLING_INTERVAL_MS);
          }
        };
        checkBusy();
      });
    }

    const layouts = await layoutManager.getLayouts();

    // 检查 if there's layout specified by app parameter
    const defaultLayoutFromParameters = layouts.find((l) => l.name === appParameters.defaultLayout);
    if (defaultLayoutFromParameters) {
      await setSelectedLayoutId(defaultLayoutFromParameters.id, { saveToProfile: true });
      return;
    }

    // It there is defaultLayout setted but didnt found layout, show error to user
    if (appParameters.defaultLayout) {
      enqueueSnackbar(t("noDefaultLayoutParameter", { layoutName: appParameters.defaultLayout }), {
        variant: "warning",
      });
    }

    // Retrieve selected layout id from user's profile. If there's no layout specified
    // or we can't load it then save and select default layout
    const layout = currentLayoutId
      ? layouts.find((element) => element.id === currentLayoutId)
      : undefined;

    if (layout) {
      await setSelectedLayoutId(currentLayoutId, { saveToProfile: false });
      return;
    }

    if (layouts.length > 0) {
      const orgLayouts = layouts.filter((l) => l.permission.startsWith(ORG_PERMISSION_PREFIX));
      const layoutsToSort = orgLayouts.length > 0 ? orgLayouts : layouts;
      const sortedLayouts = [...layoutsToSort].sort((a, b) => a.name.localeCompare(b.name));
      await setSelectedLayoutId(sortedLayouts[0]!.id);
      return;
    }

    const initialData = await loadBundledDefaultLayout(hiddenPanelTypes);

    const newLayout = await layoutManager.saveNewLayout({
      name: "Default",
      data: initialData,
      permission: "CREATOR_WRITE",
    });
    await setSelectedLayoutId(newLayout.id);

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [getUserProfile, hiddenPanelTypes, layoutManager, setSelectedLayoutId, enqueueSnackbar]);

  const { updateSharedPanelState } = useUpdateSharedPanelState(layoutStateRef, setLayoutState);

  const resetCurrentLayoutToDefault = useCallback(async () => {
    const currentLayout = layoutStateRef.current.selectedLayout;
    if (!currentLayout?.data) {
      return;
    }

    const nextLayoutData = await loadBundledDefaultLayout(hiddenPanelTypes);
    const panelTypesInUse = _.uniq(Object.keys(nextLayoutData.configById).map(getPanelTypeFromId));

    setSelectedPanelIds([]);
    setLayoutState({
      layoutResetCounter: (layoutStateRef.current.layoutResetCounter ?? 0) + 1,
      sharedPanelState: _.pick(layoutStateRef.current.sharedPanelState, panelTypesInUse),
      selectedLayout: {
        id: currentLayout.id,
        data: nextLayoutData,
        name: currentLayout.name,
        edited: true,
      },
    });

    void analytics.logEvent(AppEvent.APP_BAR_CLICK_CTA, {
      action: "reset-default-layout",
    });
  }, [analytics, hiddenPanelTypes, setLayoutState, setSelectedPanelIds]);

  const actions: ICurrentLayout["actions"] = useMemo(
    () => ({
      updateSharedPanelState,
      setSelectedLayoutId,
      resetCurrentLayoutToDefault,
      getCurrentLayoutState: () => layoutStateRef.current,

      savePanelConfigs: (payload: SaveConfigsPayload) => {
        performAction({ type: "SAVE_PANEL_CONFIGS", payload });
      },
      updatePanelConfigs: (
        panelType: string,
        perPanelFunc: (config: PanelConfig) => PanelConfig,
      ) => {
        performAction({ type: "SAVE_FULL_PANEL_CONFIG", payload: { panelType, perPanelFunc } });
      },
      createTabPanel: (payload: CreateTabPanelPayload) => {
        performAction({ type: "CREATE_TAB_PANEL", payload });
        setSelectedPanelIds([]);
        void analytics.logEvent(AppEvent.PANEL_ADD, { type: "Tab" });
      },
      changePanelLayout: (payload: ChangePanelLayoutPayload) => {
        performAction({ type: "CHANGE_PANEL_LAYOUT", payload });
      },
      overwriteGlobalVariables: (payload: Record<string, VariableValue>) => {
        performAction({ type: "OVERWRITE_GLOBAL_DATA", payload });
      },
      setGlobalVariables: (payload: Record<string, VariableValue>) => {
        performAction({ type: "SET_GLOBAL_DATA", payload });
      },
      setUserScripts: (payload: Partial<UserScripts>) => {
        performAction({ type: "SET_USER_NODES", payload });
      },
      setPlaybackConfig: (payload: Partial<PlaybackConfig>) => {
        performAction({ type: "SET_PLAYBACK_CONFIG", payload });
      },
      closePanel: (payload: ClosePanelPayload) => {
        performAction({ type: "CLOSE_PANEL", payload });

        const closedId = getNodeAtPath(payload.root, payload.path);
        // Deselect removed panel
        setSelectedPanelIds((ids) => ids.filter((id) => id !== closedId));

        void analytics.logEvent(
          AppEvent.PANEL_DELETE,
          typeof closedId === "string" ? { type: getPanelTypeFromId(closedId) } : undefined,
        );
      },
      splitPanel: (payload: SplitPanelPayload) => {
        performAction({ type: "SPLIT_PANEL", payload });
      },
      swapPanel: (payload: SwapPanelPayload) => {
        // 选择 new panel if original panel was selected. We don't know what
        // new panel id will be so we diff panelIds of old and
        // new layout so we can select new panel.
        const originalIsSelected = selectedPanelIds.current.includes(payload.originalId);
        const beforePanelIds = Object.keys(
          layoutStateRef.current.selectedLayout?.data?.configById ?? {},
        );
        performAction({ type: "SWAP_PANEL", payload });
        if (originalIsSelected) {
          const afterPanelIds = Object.keys(
            layoutStateRef.current.selectedLayout?.data?.configById ?? {},
          );
          setSelectedPanelIds(_.difference(afterPanelIds, beforePanelIds));
        }
        void analytics.logEvent(AppEvent.PANEL_ADD, { type: payload.type, action: "swap" });
        void analytics.logEvent(AppEvent.PANEL_DELETE, {
          type: getPanelTypeFromId(payload.originalId),
          action: "swap",
        });
      },
      moveTab: (payload: MoveTabPayload) => {
        performAction({ type: "MOVE_TAB", payload });
      },
      addPanel: (payload: AddPanelPayload) => {
        performAction({ type: "ADD_PANEL", payload });
        void analytics.logEvent(AppEvent.PANEL_ADD, { type: getPanelTypeFromId(payload.id) });
      },
      dropPanel: (payload: DropPanelPayload) => {
        performAction({ type: "DROP_PANEL", payload });
        void analytics.logEvent(AppEvent.PANEL_ADD, {
          type: payload.newPanelType,
          action: "drop",
        });
      },
      startDrag: (payload: StartDragPayload) => {
        performAction({ type: "START_DRAG", payload });
      },
      endDrag: (payload: EndDragPayload) => {
        performAction({ type: "END_DRAG", payload });
      },
    }),
    [
      analytics,
      performAction,
      resetCurrentLayoutToDefault,
      setSelectedLayoutId,
      setSelectedPanelIds,
      updateSharedPanelState,
    ],
  );

  const value: ICurrentLayout = useShallowMemo({
    addLayoutStateListener,
    removeLayoutStateListener,
    addSelectedPanelIdsListener,
    removeSelectedPanelIdsListener,
    mosaicId,
    getSelectedPanelIds,
    setSelectedPanelIds,
    actions,
  });

  return (
    <CurrentLayoutContext.Provider value={value}>
      {children}
      {incompatibleLayoutVersionError && (
        <IncompatibleLayoutVersionAlert
          onUpgrade={upgradeHandler}
          onClose={() => {
            // 拒绝升级：记录 bundled 版本为已接受，下次启动不再弹
            void (async () => {
              try {
                const resp = await fetch("./autodrive-layouts.json", { cache: "no-store" });
                if (resp.ok) {
                  const bundled = (await resp.json()) as LayoutData;
                  const declinedVersion = bundled.version ?? 0;
                  await setUserProfile({
                    acceptedDefaultLayoutVersion: declinedVersion,
                  });
                  acceptedLayoutVersionRef.current = Math.max(acceptedLayoutVersionRef.current, declinedVersion);
                }
              } catch {
                // silently fall through
              }
            })();
            setIncompatibleLayoutVersionError(false);
            setUpgradeHandler(undefined);
          }}
        />
      )}
    </CurrentLayoutContext.Provider>
  );
}
