import { runtimeDefaults } from "../../server/src/runtimeConfig.js";
import { attachRuntime, type RuntimeIO } from "../../server/src/socketRuntime.js";

export type { RuntimeIO, RuntimeSocket } from "../../server/src/socketRuntime.js";

/** One fresh transport per hosting session. Never persist private hand logs. */
export function startRuntime(io: RuntimeIO, advertise?: (code: string) => void): { dispose(): void } {
  const manager = attachRuntime(io, runtimeDefaults, { localCreateOnly: true, advertise });
  return { dispose: () => manager.dispose() };
}
