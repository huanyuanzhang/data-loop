export type AIControlCommand = "status" | "layout" | "topic" | "inspect" | "doctor" | "run";

export type AIControlResult = {
  ok: boolean;
  command: AIControlCommand;
  message: string;
  data?: Record<string, unknown>;
};

export function createOkResult(command: AIControlCommand, message: string): AIControlResult {
  return { ok: true, command, message };
}
