---
name: topic-visualization
description: Implement or change a Lichtblick 3D visualization owned by one raw topic, including its in-tree converter, renderable, settings, time and transform behavior, legend, and default layout. Use extension-visualization when output joins multiple inputs or is published as a synthetic topic.
---

# Topic Visualization

Use this skill when one input topic owns the visual result. Typical changes are a
schema converter, a topic renderable, marker geometry, a label, a namespace, or a
topic-specific legend entry. The result must be correct from that topic alone.

State retained solely to maintain one raw topic's own display is still topic-owned.
This includes marker identity bookkeeping, dropout tolerance, and separately cached
substreams multiplexed inside that topic. Do not use this skill to remember another
topic, join raw topics, or publish a derived marker topic. Those results are
extension-owned; use `extension-visualization` instead.

## Decide the boundary first

| Need | Owner |
| --- | --- |
| One raw message determines the display | Converter or renderable for that topic |
| A shared schema needs a topic-specific display | The canonical converter dispatches by `event.topic` |
| One raw topic needs retained identities, dropout tolerance, or per-source snapshots | Converter or renderable for that topic |
| Multiple raw topics, cross-topic retained state, or a derived topic | `SceneExtension` and `extension-visualization` |

Message converters are selected by `fromSchemaName` and `toSchemaName`, not by topic.
Do not register a second converter for the same schema pair expecting `undefined` to
fall through to another converter. If the existing conversion route serves multiple
topics, preserve it and make an exact-topic branch inside that route.

Before editing, read `docs/INDEX.md`, then the relevant feature docs, and inspect the
nearest renderer/converter and its tests. Record the source topic, schema, message
shape (snapshot or incremental), authoritative fields, coordinate frame, and time
field. Read [the 3D runtime contract](../visualization-3d-contract.md) before making
choices about subscriptions, marker timestamps, transforms, cleanup, legend, or a
bundled layout.

When the companion Foxglove documentation checkout is available, also read
`../foxglove-docs/docs/extensions/extension-api/message-converters.md` and
`../foxglove-docs/docs/visualization/panels/3d-panel.md`. They establish the external
converter and timestamp/TF contract that Lichtblick follows.

## Implement the topic contract

1. Route the exact requested topic before generic schema or name matching. Normalize
   leading slashes only when the local path already does so.
2. Use only fields guaranteed by that topic's schema. Validate optional arrays and
   reject missing, non-finite, or underspecified geometry instead of inventing a
   location, heading, bounding box, or velocity.
3. Treat complete snapshots as replacement state. Treat incremental streams as
   independently identified updates. Stable marker identity must include a
   topic-local namespace and source object key.
4. Keep independently useful parts separately toggleable with semantic namespaces,
   following nearby renderables. Reuse existing marker builders, palette constants,
   and label/orientation helpers rather than making a parallel primitive system.
5. A converter may declare `supportsLatestPerRenderTick: true` only when every output
   is correct from one message in isolation. Stateful accumulation, delta streams,
   history, and ordering-sensitive logic require every message instead.

For a single topic that multiplexes independently arriving source categories, keep
cache, namespaces, identities, freshness, and deletion isolated per source. Use
receive time on the playback timeline for TTL and backward-seek guards; keep each
source's effective event time on its marker headers. Do not issue topic-wide
`DELETEALL` for every substream update, because that makes one source erase the other
sources. Publish only the updated source plus precise deletes for expired identities.

Make short-gap behavior an explicit part of the topic contract. If an omitted object
must disappear immediately, delete it in the replacement update. If the upstream
occasionally emits empty or incomplete frames, retain stable identities for a bounded
TTL instead. Coordinate lifetime and deletes: an empty frame inside the tolerance
window must not eagerly delete a marker whose lifetime is intended to bridge the gap,
while a non-empty authoritative snapshot must still delete identities that genuinely
left the set. Where recreating renderables causes visible churn, stable fixed slots
with non-visible placeholders are valid, provided placeholders cannot appear as real
geometry and slot reuse is deterministic.

Use the right coordinate formula, not an incidental source field. For example, a
rear-attached label is derived from the authoritative object `position`, `heading`,
and dimensions, then offset in that object's local axis. It is not derived from the
first polygon point or a sensor measurement unless that is the specified contract.

## Time and lifecycle

The source message's effective event time is visual validity time. It determines the
marker/entity header and normal TF lookup. Playback receive time is delivery time, so
use it for freshness and replay guards. Renderer `currentTime` is playback time, so
use it for expiry and seek decisions. These are distinct clocks; do not compare them
without an explicit comparability policy.

Use `getEffectiveEventTime`, `getEffectiveEventTimeNs`, and
`getEffectiveEmbeddedTime` from `util/messageTime` rather than directly trusting a
header. A display needs a transform path from its declared frame to the Display frame
at or before its visual timestamp. `frame_locked` deliberately uses playback time for
pose updates; otherwise the renderable uses its message time.

For marker snapshot output, make replacement and clearing deliberate. A marker array
with `DELETEALL` must contain the replacement markers in the same publication, unless
the correct state is empty. On source replacement, seek, and teardown, remove old
topic-owned identities so they cannot remain visible. Do not use a zero-length marker
array as a clear operation: the marker extension ignores it.

## Surface the result to users

The legend maps the topic that owns the visible output. Add an exact rule before any
broad regex that could classify it incorrectly. The collapsed label must communicate
the domain concept, while the expanded entry explains the displayed geometry and its
selection/filtering rule. Reuse the render color and an existing preview shape where
possible.

If default layouts change, explicitly choose raw and derived topic visibility to avoid
duplicate displays. Update the affected layout data and `MAX_SUPPORTED_LAYOUT_VERSION`
together. Preserve unrelated layout version and constant changes.

## Verify the observable contract

Add focused coverage at the layer where the behavior lives: exact topic routing,
normal and malformed payloads, stable identity/replacement semantics, coordinate
formula, marker time/frame, relevant settings, and legend mapping. Add an interleaved
topic case when the schema or renderer path is shared. For retained single-topic
state, also cover interleaved source categories, a tolerated empty frame, authoritative
set shrink, TTL retirement, and backward seek. Use a targeted TypeScript check or
lightweight smoke check by default; do not run the full test suite unless requested.

For an invisible, displaced, or flickering visual, inspect source messages and the
derived markers before styling: source timestamp/frame, transform availability, IDs,
snapshot versus delta semantics, temporary placeholders, and duplicate visible layers.
