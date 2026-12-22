# Compressed access-unit pipeline

Port messages from renderer to main:

```ts
{
  type: ("access-unit", generation, timestampMicros, keyframe, hasParameterSets, data);
}
{
  type: ("reset", generation);
}
{
  type: ("playing", playing);
}
{
  type: "close";
}
```

`data` is sent as a structured-cloned `ArrayBuffer`, with a 16 MiB host-side cap. It is intentionally not included in the transferable list: this port is forwarded from renderer through preload to the main process, and transferring the buffer through that handoff can silently prevent the access-unit message from arriving. The native session starts only on a random-access access unit that includes VPS/SPS/PPS. The controller uses the existing `H265.IsKeyframe` and NALU inspection helpers, so it preserves the panel’s existing GOP and seek behavior.

The host writes accepted access units directly to mpv stdin. Node's `stdin.write()` return value is not used as a congestion signal because it reflects the pipe high-water mark rather than decoder progress; large 4K access units would otherwise be reported as congestion every frame. The current implementation still needs explicit queue-depth and mpv hardware-decoder telemetry before making `auto` the default for multi-stream deployments.

During an active native session, keyframe and VPS/SPS/PPS inspection is performed only while waiting for the first keyframe after reset, handling a seek, or retaining a paused preview. Normal playing access units skip those repeated NAL scans, reducing renderer-side work while preserving the reset and seek handshake.
