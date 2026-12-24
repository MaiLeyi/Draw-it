import type { DrawItApi } from "@drawit/core";

declare global {
  interface Window {
    api: DrawItApi;
  }
}

export {};
