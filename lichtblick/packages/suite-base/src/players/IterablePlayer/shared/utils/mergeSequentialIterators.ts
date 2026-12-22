// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { Heap } from "heap-js";

import { Time, compare } from "@lichtblick/rostime";
import {
  IIterableSource,
  IteratorResult,
  MessageIteratorArgs,
} from "@lichtblick/suite-base/players/IterablePlayer/IIterableSource";
import { SequentialIteratorMergeOptions } from "@lichtblick/suite-base/players/IterablePlayer/shared/types";

import { sourceOverlapsRange } from "./sourceTimeOverlap";

/** Merge by absolute time, activating later files only when they can precede the next event. */
export async function* mergeSequentialIterators<T extends IteratorResult>(
  sources: IIterableSource[],
  args: MessageIteratorArgs,
): AsyncIterableIterator<Readonly<T>> {
  const relevant = sources.filter((source) => sourceOverlapsRange(source, args.start, args.end));
  const pending = relevant
    .filter((source) => source.getStart?.() != undefined && source.getEnd?.() != undefined)
    .sort((a, b) => compare(a.getStart!()!, b.getStart!()!));
  const unknown = relevant.filter(
    (source) => source.getStart?.() == undefined || source.getEnd?.() == undefined,
  );
  type Node = SequentialIteratorMergeOptions<T> & { order: number };
  const heap = new Heap<Node>((a, b) => {
    const timeOrder = compare(getTime(a.value), getTime(b.value));
    return timeOrder === 0 ? a.order - b.order : timeOrder;
  });
  const active = new Set<AsyncIterableIterator<Readonly<IteratorResult>>>();
  let nextSource = 0;
  let order = 0;

  async function activate(source: IIterableSource): Promise<void> {
    const iterator = source.messageIterator(args);
    active.add(iterator);
    const first = await iterator.next();
    if (first.done === true) {
      active.delete(iterator);
    } else {
      heap.push({ value: first.value as T, iterator, order: order++ });
    }
  }

  try {
    for (const source of unknown) {
      await activate(source);
    }
    while (!heap.isEmpty() || nextSource < pending.length) {
      if (heap.isEmpty()) {
        await activate(pending[nextSource++]!);
        continue;
      }
      const next = pending[nextSource];
      if (next && compare(next.getStart!()!, getTime(heap.peek()!.value)) <= 0) {
        await activate(next);
        nextSource++;
        // Activation can introduce an earlier event: re-evaluate the heap before popping.
        continue;
      }
      const node = heap.pop()!;
      yield node.value;
      const result = await node.iterator.next();
      if (result.done === true) {
        active.delete(node.iterator);
      } else {
        heap.push({ ...node, value: result.value as T });
      }
    }
  } finally {
    // Include the iterator currently suspended at yield and any failed initial activation.
    await Promise.all([...active].map(async (iterator) => await iterator.return?.()));
  }
}

function getTime(event: IteratorResult): Time {
  if (event.type === "message-event") {
    return event.msgEvent.receiveTime;
  }
  if (event.type === "stamp") {
    return event.stamp;
  }
  return { sec: Number.MAX_SAFE_INTEGER, nsec: 0 };
}
