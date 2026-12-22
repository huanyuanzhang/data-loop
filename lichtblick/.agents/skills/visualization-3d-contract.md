# Lichtblick 3D Visualization Contract

This reference captures behavior verified against the current Lichtblick source and
the companion Foxglove documentation. Read it before changing a topic converter,
renderable, or `SceneExtension` when the task involves time, transforms, subscriptions,
synthetic markers, legends, or layouts.

## Sources of truth

| Concern | Lichtblick implementation | Foxglove contract |
| --- | --- | --- |
| Converter routing and sampling | `packages/suite-base/src/panels/ThreeDeeRender/ThreeDeeRender.tsx`, `IRenderer.ts` | `../foxglove-docs/docs/extensions/extension-api/message-converters.md` |
| Extension frame lifecycle | `Renderer.ts`, `SceneExtension.ts`, `SceneExtensionConfig.ts` | - |
| Effective message time | `packages/suite-base/src/util/messageTime.ts` | `../foxglove-docs/docs/visualization/panels/3d-panel.md` |
| Marker topic behavior | `renderables/Markers.ts`, `TopicMarkers.ts` | `../foxglove-docs/docs/visualization/message-schemas/scene-entity.md` |
| Legend and built-in layouts | `Legend.tsx`, `legendTopicMap.ts`, `SceneExtensionConfig.ts`, `packages/suite-base/src/panels/ThreeDeeRender/layout/` | - |

The `../foxglove-docs` paths refer to the sibling official documentation checkout.
When it is absent, use the corresponding upstream documentation and treat the
Lichtblick source as the implementation authority.

## Routing and subscriptions

Converters are schema-to-schema routes. A converter callback receives one message, and
the panel requests its destination schema with `convertTo`. A topic-specific branch is
therefore inside the canonical converter, based on `event.topic`; duplicate routes for
the same schema pair do not provide a fallback chain.

Lichtblick creates normal renderer subscriptions only when their topic is visible.
`RendererSubscription.shouldSubscribe` overrides this and is evaluated whenever the
available topics or 3D settings change. An extension should explicitly subscribe to a
hidden raw source only when that source is required to produce a visible derived layer.

Normal subscriptions use `latest-per-render-tick`; `preload` or
`requiresAllMessages` disables that sampling. `requiresAllMessages` is for ordered
or accumulating streams, not a general extension-state switch. For complete snapshots
that only need the last value from each topic in a renderer frame,
`onlyLastByTopicMessage` can avoid needless handler work.

## Frame ordering and retained state

On each render frame, `Renderer.#handleSubscriptionQueues()` handles registered topic
queues first and schema queues second. It then calls `startFrame(currentTime,
renderFrameId, fixedFrameId)` for each `SceneExtension` in extension registration
order. This gives an extension a coherent post-queue point to publish one join from
its cached inputs; it does not make those inputs temporally aligned.

An extension that combines inputs should cache source snapshots in handlers and join
them in `startFrame()`. Each cached entry needs the message and its effective event
time plus receive time. The product contract must choose one of:

| Join model | Suitable case | Required state |
| --- | --- | --- |
| Latest snapshots | Display remains meaningful with each source's latest valid state | One snapshot per source/topic |
| Nearest sample | Correlation requires related source times | Bounded time history and a nearest rule |
| Maximum skew | Result is unsafe/misleading beyond an age difference | Source times and an explicit threshold |

Do not use callback order or shared render-frame delivery as the alignment rule.

`removeAllRenderables()` is called during clear, seek, and source changes. Clearing
caches is simplest and waits for new input. Retaining caches can avoid a blank frame,
but requires a replay gate and rebuild ordering: some extensions clear before
`Markers`, so a direct synthetic rebuild can be discarded later in the same cleanup.
`LeadVehicles.ts` demonstrates retained state and deferred rebuild; `AebTargets.ts`
demonstrates cache clearing. Neither is a universal default.

## Three time domains and transforms

| Value | Meaning | Use it for |
| --- | --- | --- |
| Effective event time | Valid source/business time, falling back to receive time when metadata is invalid | Marker/entity header, normal transform lookup, source-to-source time alignment |
| Receive time | Time the player delivered the event | Freshness, expiry window, replay/source ordering guards |
| `startFrame()` current time | Current playback time | Expiry evaluation and detecting state that lies in the future after a backward seek |

Use `getEffectiveEventTime`, `getEffectiveEventTimeNs`, and
`getEffectiveEmbeddedTime`; the latter checks whether an embedded stamp is comparable
to the event timeline before accepting it. Do not silently compare values from these
different domains.

The 3D Panel renders data at each message's own timestamp. It needs a transform path
from object frame to Display frame at or before that timestamp. In `SceneExtension`,
normal renderables are transformed at their message time; `frameLocked` renderables
are transformed at `currentTime`. A missing, invalid, or incompatible marker stamp is
therefore a spatial correctness problem, not metadata decoration.

## Marker arrays and synthetic topics

`Markers.addMarkerArray(topic, markerArray, receiveTime)` creates/updates a synthetic
topic when the name is not among recorded topics. Its relevant behavior is:

- it derives synthetic topic message time from the first marker header stamp;
- it gives each marker its own effective embedded header time;
- it stores the supplied receive time for staleness behavior;
- it ignores an empty marker array;
- it rebuilds settings when the synthetic topic or namespace first appears.

For complete derived snapshots, emit a marker array containing one `DELETEALL` marker
and all current markers. To produce an empty state, send a `DELETEALL` marker by
itself. Give markers stable `(namespace, id)` pairs. Sending `DELETEALL` in one source
callback and replacements in another creates a visible transient clear.

Output header frame and timestamp must be selected by the visual contract. For a join
where one source owns obstacle geometry, use that geometry source's validated frame
and effective event time unless the feature deliberately defines another coordinate
contract. Avoid treating an existing extension's convenient `receiveTime` stamp as a
general pattern.

## Settings, legends, and layouts

Extensions may need raw inputs when their visible raw topics are hidden, but the
settings/legend must describe the output users actually see. `Legend.tsx` builds
entries from visible configured topics and visible synthetic marker topics, then calls
`getLegendItemsForTopics`. Add exact synthetic-topic mappings before broad matching
rules in `legendTopicMap.ts`; a generic EM/obstacle rule otherwise captures them.

Use a recognizable domain label in collapsed legend state. Expanded legend content
must correspond to rendered color, shape, and selection/association semantics. Reuse
shared colors and existing preview shapes where they accurately represent the visual.

For changed default layouts, explicitly set relevant raw and synthetic topic visibility
per 3D panel. Update the serialized layout version and `MAX_SUPPORTED_LAYOUT_VERSION`
together. The goal is deterministic defaults without duplicate semantic geometry.

## Practical checks

- Is the source a complete snapshot or a delta/history stream?
- What exact frame and timestamp is attached to every rendered primitive?
- Does a valid transform path exist at that timestamp?
- If joined, which source owns geometry, which selects it, and what is the temporal
  acceptance rule?
- Does source cache survive seek? If so, can it render a receive-time-future snapshot?
- Does every complete derived update clear and replace in the same marker array?
- Is the user-visible topic enabled in defaults and mapped to the correct legend item?
