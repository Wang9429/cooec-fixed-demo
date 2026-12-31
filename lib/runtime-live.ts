import { emptyRuntime, type RuntimeState } from "./runtime-model";

let liveRuntime: RuntimeState = emptyRuntime();

export function syncRuntime(next: RuntimeState) {
  liveRuntime = next;
}

export function getRuntime(): RuntimeState {
  return liveRuntime;
}
