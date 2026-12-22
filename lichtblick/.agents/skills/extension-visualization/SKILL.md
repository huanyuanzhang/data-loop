---
name: extension-visualization
description: Implement or change a Lichtblick SceneExtension visualization that joins raw topics, retains cross-topic or extension-owned state, or owns a synthetic marker topic, including replay-safe time alignment, settings, legend, and layouts. Do not use for state owned entirely by one raw topic's converter or renderable.
---

# Extension Visualization

Use this skill when the visual result is owned by an extension rather than one raw
topic: it combines raw topics, carries cross-topic or extension-owned state across
callbacks, or emits a named derived marker topic. State used only for one raw topic's
own marker identities, dropout tolerance, or multiplexed substreams remains
topic-owned and uses `topic-visualization`. A message converter is not a cross-topic
state store.

## Establish the data contract

Before implementation, read `docs/INDEX.md`, the relevant feature documentation,
`SceneExtensionConfig.ts`, and the closest extension. Read
[the 3D runtime contract](../visualization-3d-contract.md) in full. It records the
current renderer ordering and marker/legend mechanics that determine whether this
kind of feature is correct in replay as well as live data.

Read `AebTargets.ts` for a small snapshot join, `LeadVehicles.ts` for state/history
and seek handling, and `TrafficControlAnchors.ts` for cached source rebuilds. They
are references, not templates: choose their lifecycle behavior only when its data
contract matches yours. When available, also read the companion Foxglove docs:

- `../foxglove-docs/docs/extensions/extension-api/message-converters.md`
- `../foxglove-docs/docs/visualization/panels/3d-panel.md`
- `../foxglove-docs/docs/visualization/message-schemas/scene-entity.md`

Write the join contract before code. It must name:

- source and synthetic output topics, schemas, and exact subscription predicates;
- the authoritative source for geometry/frame/time and the source that selects or
  annotates it;
- join key and duplicate/placeholder policy;
- alignment model: latest available snapshots, nearest history sample, or maximum
  tolerated skew; and
- empty, unmatched, malformed, settings-disabled, source-change, and backward-seek
  behavior.

`latest available` is a valid and common contract, but it is not timestamp alignment.
If temporal alignment affects meaning, keep enough history and make a measured nearest
or bounded-skew join. Never depend on source callback order for the result.

## Build the extension as a frame-state machine

Use exact `shouldSubscribe(topic)` predicates for each raw source. By default a
subscription exists only for a visible topic; derived output commonly needs hidden
raw inputs, so opt in explicitly when its output needs them. `shouldSubscribe` is
re-evaluated when topics and panel settings change.

In each handler, validate and cache a typed source snapshot containing at least the
message, effective message time, and receive time. Mark the derived output dirty.
Do not publish a partial correlation inside a source callback. Lichtblick processes
all subscribed topic queues, then schema queues, then calls every extension's
`startFrame()` in registration order. Publish one coherent join in `startFrame()`
after the current frame's caches are updated.

Use `filterQueue: onlyLastByTopicMessage` only when the final source snapshot is all
that matters. Set `requiresAllMessages` only for streams where every event changes
state, such as deltas, history, or ordered sequence processing. It is not required
merely because the extension has retained state.

At publish time, read `renderer.config.topics[sourceTopic]` for any live visibility or
filter decision and handle `configChange`; an event's historical `topicConfig` is not
the current setting. Keep this policy separate from raw subscription policy so hiding
diagnostics does not accidentally stop a derived safety/semantic layer.

Name the authoritative update trigger. Auxiliary topics may annotate retained
geometry, but their empty, malformed, or differently paced callbacks must not clear or
partially republish it. Coalesce all callbacks from a render frame and publish the
joined result once in `startFrame()` so callback order cannot create a transient
intermediate picture.

## Use timestamps, TF, and marker state deliberately

Use effective event time for visual validity and marker headers, receive time for
freshness/replay delivery guards, and `currentTime` for playback/seek comparisons.
They are different clocks. Use the helpers in `util/messageTime` and document the
fallback when source stamps are invalid or incomparable.

For a geometry/selectors join, the geometry owner's effective time and frame normally
own the output marker header. Guard cached data during replay: a source whose receive
time is after `currentTime` must not be rendered into an earlier playback frame. Do
not stamp every derived marker with `currentTime` merely to make it appear; the chosen
timestamp requires a transform to the Display frame at or before that time.

Publish synthetic markers through `Markers.addMarkerArray(outputTopic, markerArray,
receiveTime)`. Marker array semantics are material:

- the first marker's header stamp becomes the synthetic topic's message time;
- an empty array is ignored, so publish `DELETEALL` to clear output;
- `DELETEALL` and replacement markers belong in one array for a snapshot update;
- marker IDs and namespaces must be stable across snapshots.

An authoritative snapshot with zero valid targets still needs an explicit `DELETEALL`
so targets from the preceding snapshot disappear. If the contract includes a stale
timeout, compare `currentTime` with retained receive time, guard against future cached
input after backward seek, and clear once on the active-to-stale transition rather
than publishing a clear every frame. Reset that transition only when a new
authoritative snapshot arrives.

Choose `removeAllRenderables()` intentionally. The renderer calls it on clear, seek,
and source changes. Either clear source caches and await new messages, or retain only
replay-safe state and arrange a dirty rebuild after the marker extension has cleared
its output. In both designs, do not render future cached input after backward seek and
ensure old derived markers are deleted. Dispose event listeners, custom layers, timers,
and unmanaged GPU resources.

## Make the synthetic surface coherent

Treat the synthetic output topic as a first-class user-facing topic. Add its exact
name before generic rules in `legendTopicMap.ts`; the legend only includes visible
topics, so mapping a hidden raw input does not document the visible result. Give the
collapsed label domain meaning and the expanded item the actual color, primitive,
selection rule, and data association.

Set bundled layout defaults explicitly: show the synthetic semantic topic and hide a
raw layer only where their simultaneous rendering is duplicate/noisy. Bump the layout
data version and `MAX_SUPPORTED_LAYOUT_VERSION` together. Use a shared semantic color
and existing legend preview shape unless the rendered primitive needs a new one.

## Verify failure modes, not just the happy path

Add a pure join/marker-builder test when possible, plus focused extension coverage for
reversed source delivery, duplicate and empty placeholders, unmatched keys, invalid
geometry, source settings updates, synthetic clearing, and marker ID stability. Where
the feature retains state, cover an authoritative empty snapshot, stale-timeout
transition, backward seek, source replacement, and disposal.
Test the selected alignment boundary rather than assuming same-render-frame delivery
means same sensor time. Verify the final synthetic topic and semantic legend label.

When output flashes, compare consecutive dumped messages and derived marker arrays:
IDs/slots, placeholder frames, `DELETEALL` cadence, join acceptance, source timestamp
skew, receive-time replay guards, transform availability, and raw/derived visibility.
Changing text or color cannot correct an unstable ownership or time policy.
