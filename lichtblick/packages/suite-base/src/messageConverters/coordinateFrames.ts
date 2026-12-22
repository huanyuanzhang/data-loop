export function normalizeVehicleFrameId(header: Record<string, unknown> | undefined): string {
  if (header) {
    header.frame_id = "vehicle";
  }
  return "vehicle";
}
