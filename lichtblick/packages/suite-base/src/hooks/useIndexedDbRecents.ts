// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { set as idbSet, get as idbGet, createStore as idbCreateStore } from "idb-keyval";
import * as _ from "lodash-es";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAsync } from "react-use";
import { v4 as uuid } from "uuid";

import Logger from "@lichtblick/log";
import { KEY_WORKSPACE_PREFIX } from "@lichtblick/suite-base/constants/browserStorageKeys";

const log = Logger.getLogger(__filename);

const IDB_KEY = "recents";
const IDB_STORE = idbCreateStore(`${KEY_WORKSPACE_PREFIX}lichtblick-recents`, "recents");

type RecentRecordCommon = {
  // Record id - use IndexedDbRecentsStore.GenerateRecordId() to generate
  id: string;

  // source id
  sourceId: string;

  // primary text for recent record
  title: string;

  // 可选的label for recent record
  label?: string;
};

type RecentConnectionRecord = RecentRecordCommon & {
  type: "connection";
  // 可选的arguments stored with recent entry
  extra?: Record<string, string | undefined>;
};

type RecentFileRecord = RecentRecordCommon & {
  type: "file";
  handles: FileSystemFileHandle[]; // foxglove-depcheck-used: @types/wicg-file-system-access
};

// Make sure users with old recents can still use them
type OldRecentRecord = {
  handle?: FileSystemFileHandle;
};

type UnsavedRecentRecord = Omit<RecentConnectionRecord, "id"> | Omit<RecentFileRecord, "id">;

/** RecentRecord 类型 */
export type RecentRecord = RecentConnectionRecord | RecentFileRecord;

interface IRecentsStore {
  // Recent records
  recents: RecentRecord[];

  // 添加 new recent
  addRecent: (newRecent: UnsavedRecentRecord) => void;

  // 保存 changes
  save: () => Promise<void>;
}

function useIndexedDbRecents(): IRecentsStore {
  const { value: initialRecents, loading } = useAsync(
    async () => await idbGet<(RecentRecord & OldRecentRecord)[] | undefined>(IDB_KEY, IDB_STORE),
    [],
  );

  const [recents, setRecents] = useState<RecentRecord[]>([]);

  // Track new recents in ref and update state after persisting
  const newRecentsRef = useRef<RecentRecord[]>([]);

  const save = useCallback(async () => {
    // We don't save until we've loaded our existing recents. This ensures we include stored recents when we save
    if (loading) {
      return;
    }

    // new recent appears at start of list
    const recentsToSave: RecentRecord[] = [];

    // For every ref in newRecentsRef, we need to eliminate any potential duplicates already in
    // recentsToSave
    for (const newRecent of newRecentsRef.current) {
      let exists = false;
      for (const savedRecent of recentsToSave) {
        if (exists) {
          continue;
        }

        // 过滤 file recents to ignore any previous recent that match this record.
        // This happens if we want to add file to recents that we already have
        if (
          savedRecent.type === "file" &&
          newRecent.type === savedRecent.type &&
          newRecent.sourceId === savedRecent.sourceId &&
          newRecent.title === savedRecent.title
        ) {
          exists = true;
        }

        // 过滤 connection recents which match same sourceId and extra args
        if (
          savedRecent.type === "connection" &&
          newRecent.type === savedRecent.type &&
          savedRecent.sourceId === newRecent.sourceId &&
          _.isEqual(newRecent.extra, savedRecent.extra)
        ) {
          exists = true;
        }
      }

      // Max 5 entries
      if (!exists && recentsToSave.length < 5) {
        recentsToSave.push(newRecent);
      }
    }

    setRecents(recentsToSave);
    idbSet(IDB_KEY, recentsToSave, IDB_STORE).catch((err: unknown) => {
      log.error(err);
    });
  }, [loading]);

  // 设置 first load records from store to state
  useLayoutEffect(() => {
    if (loading) {
      return;
    }

    const haveUnsavedRecents = newRecentsRef.current.length > 0;

    if (initialRecents) {
      for (const initialRecent of initialRecents) {
        if (initialRecent.type === "file" && initialRecent.handle) {
          // We don't have access to file handles so we can't verify if files still exist
          initialRecent.handles = [initialRecent.handle];
        }
      }

      newRecentsRef.current.push(...initialRecents);
    }

    if (haveUnsavedRecents) {
      void save();
    } else {
      // No new recents by time we loaded our initial recents so we don't need to save
      // Normally save invokes set - but since we don't need to save we set here
      setRecents(newRecentsRef.current);
    }
  }, [loading, initialRecents, save]);

  const addRecent = useCallback(
    (record: UnsavedRecentRecord) => {
      const fullRecord: RecentRecord = {
        id: uuid(),
        ...record,
      };
      newRecentsRef.current.unshift(fullRecord);
      void save();
    },
    [save],
  );

  return useMemo<IRecentsStore>(() => {
    return {
      recents,
      addRecent,
      save,
    };
  }, [addRecent, recents, save]);
}

/** 默认导出 useIndexedDbRecents */
export default useIndexedDbRecents;
