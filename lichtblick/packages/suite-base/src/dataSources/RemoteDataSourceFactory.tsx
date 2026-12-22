// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import path from "path";

import { AllowedFileExtensions } from "@lichtblick/suite-base/constants/allowedFileExtensions";
import {
  IDataSourceFactory,
  DataSourceFactoryInitializeArgs,
} from "@lichtblick/suite-base/context/PlayerSelectionContext";
import { IterablePlayer } from "@lichtblick/suite-base/players/IterablePlayer";
import { WorkerSerializedIterableSource } from "@lichtblick/suite-base/players/IterablePlayer/WorkerSerializedIterableSource";
import { Player } from "@lichtblick/suite-base/players/types";
import { getDisplayNameFromUrl } from "@lichtblick/suite-base/util/getDisplayNameFromUrl";

const initWorkers: Record<string, () => Worker> = {
  ".bag": () => {
    return new Worker(
      // foxglove-depcheck-used: babel-plugin-transform-import-meta
      new URL(
        "@lichtblick/suite-base/players/IterablePlayer/BagIterableSourceWorker.worker",
        import.meta.url,
      ),
    );
  },
  ".mcap": () => {
    return new Worker(
      // foxglove-depcheck-used: babel-plugin-transform-import-meta
      new URL(
        "@lichtblick/suite-base/players/IterablePlayer/Mcap/McapIterableSourceWorker.worker",
        import.meta.url,
      ),
    );
  },
  ".ebag": () => {
    return new Worker(
      // foxglove-depcheck-used: babel-plugin-transform-import-meta
      new URL(
        "@lichtblick/suite-base/players/IterablePlayer/Ebag/EbagIterableSourceWorker.worker",
        import.meta.url,
      ),
    );
  },
  ".db3": () => {
    return new Worker(
      // foxglove-depcheck-used: babel-plugin-transform-import-meta
      new URL(
        "@lichtblick/suite-base/players/IterablePlayer/rosdb3/RosDb3IterableSourceWorker.worker",
        import.meta.url,
      ),
    );
  },
};

const fileTypesAllowed: AllowedFileExtensions[] = [
  AllowedFileExtensions.BAG,
  AllowedFileExtensions.MCAP,
  AllowedFileExtensions.EBAG,
  AllowedFileExtensions.DB3,
];

// 多 URL 场景要求所有文件扩展名一致，否则无法复用同一类 worker/player。
/** check Extension Match */
export function checkExtensionMatch(fileExtension: string, previousExtension?: string): string {
  if (previousExtension != undefined && previousExtension !== fileExtension) {
    throw new Error("All sources need to be from the same type");
  }
  return fileExtension;
}

class RemoteDataSourceFactory implements IDataSourceFactory {
  public id = "remote-file";

  // 兼容旧 deep-link 中分裂的 factory id；现在统一收敛到一个“Remote file”入口。
  public legacyIds = ["mcap-remote-file", "ros1-remote-bagfile"];

  public type: IDataSourceFactory["type"] = "connection";
  public displayName = "Remote file";
  public iconName: IDataSourceFactory["iconName"] = "FileASPX";
  public supportedFileTypes = fileTypesAllowed;
  public description =
    "Open pre-recorded .bag, .mcap, .ebag, or .db3 files from a remote location.";
  public docsLinks = [
    {
      label: "ROS 1",
      url: "https://lichtblick-suite.github.io/docs/docs/connecting-to-data/frameworks/ros1/",
    },
    {
      label: "MCAP",
      url: "https://lichtblick-suite.github.io/docs/docs/connecting-to-data/frameworks/mcap/",
    },
  ];

  public formConfig = {
    fields: [
      {
        id: "url",
        label: "Remote file URL",
        placeholder: "https://example.com/part1.ebag,https://example.com/part2.ebag",
        validate: (newValue: string): Error | undefined => {
          return this.#validateUrl(newValue);
        },
      },
    ],
  };

  public warning = "Loading large files over HTTP can be slow";

  public initialize(args: DataSourceFactoryInitializeArgs): Player | undefined {
    if (args.params?.url == undefined) {
      return;
    }
    const urls = args.params.url.split(",").map((url) => url.trim());

    let nextExtension: string | undefined = undefined;
    let extension = "";

    urls.forEach((url) => {
      extension = path.extname(new URL(url).pathname);
      nextExtension = checkExtensionMatch(extension, nextExtension);
    });

    // 根据扩展名挑选对应 iterable worker，最终统一走 IterablePlayer。
    const initWorker = initWorkers[extension]!;

    const initArgs = urls.length === 1 ? { url: urls[0] } : { urls };
    const source = new WorkerSerializedIterableSource({ initWorker, initArgs });

    return new IterablePlayer({
      source,
      name: getDisplayNameFromUrl(urls.join()),
      metricsCollector: args.metricsCollector,
      urlParams: { urls },
      sourceId: this.id,
      messageTimeBasis: args.messageTimeBasis,
      // Deliver the first 99ms playback window without waiting for the 10s cache target.
      minReadAheadDuration:
        extension === AllowedFileExtensions.EBAG ? { sec: 0, nsec: 100_000_000 } : undefined,
    });
  }

  #validateUrl(newValue: string): Error | undefined {
    try {
      let previousExtension: string | undefined;
      for (const value of newValue.split(",")) {
        const url = new URL(value.trim());
        const extension = path.extname(url.pathname) as AllowedFileExtensions;
        if (extension.length === 0) {
          return new Error("URL must end with a filename and extension");
        }
        if (!this.supportedFileTypes.includes(extension)) {
          const supportedExtensions = new Intl.ListFormat("en-US", { style: "long" }).format(
            this.supportedFileTypes,
          );
          return new Error(`Only ${supportedExtensions} files are supported.`);
        }
        if (previousExtension != undefined && previousExtension !== extension) {
          return new Error("All sources need to be from the same type");
        }
        previousExtension = extension;
      }

      return undefined;
    } catch (err: unknown) {
      console.error(err);
      return new Error("Enter a valid url");
    }
  }
}

/** 默认导出 RemoteDataSourceFactory */
export default RemoteDataSourceFactory;
