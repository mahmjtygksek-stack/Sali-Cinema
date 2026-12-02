const DEFAULT_TIMEOUT_MS = 30_000;
const MEDIA_PREPARATION_TIMEOUT_MS = 5 * 60_000;
const AI_SUBTITLE_TIMEOUT_MS = 15 * 60_000;

let installed = false;

const requestSignal = (input: RequestInfo | URL, init?: RequestInit) => {
  if (init?.signal) return init.signal;
  if (typeof Request !== "undefined" && input instanceof Request) return input.signal;
  return null;
};

const requestUrl = (input: RequestInfo | URL) => {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
};

const requestDeadline = (input: RequestInfo | URL, fallbackMs: number) => {
  const url = requestUrl(input);
  if (/\/api\/subtitles\/generate-turkish(?:\?|$)/i.test(url)) return AI_SUBTITLE_TIMEOUT_MS;
  if (/\/api\/real-debrid\/(?:resolve|search|segment-playback)(?:\/|\?|$)/i.test(url)) {
    return MEDIA_PREPARATION_TIMEOUT_MS;
  }
  return fallbackMs;
};

/**
 * Installs one deterministic deadline for the application's explicit fetches.
 * Native media elements/Media3 do not use window.fetch, so long-running video
 * bodies remain untouched while API, metadata and subtitle calls can no longer
 * hang forever. Existing cancellation signals are preserved and combined.
 */
export const installNetworkTimeout = (timeoutMs = DEFAULT_TIMEOUT_MS) => {
  if (installed || typeof window === "undefined" || typeof window.fetch !== "function") return;
  installed = true;
  const nativeFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init: RequestInit = {}) => {
    const fallbackMs = Math.max(1_000, Number(timeoutMs) || DEFAULT_TIMEOUT_MS);
    const timeoutSignal = AbortSignal.timeout(requestDeadline(input, fallbackMs));
    const parentSignal = requestSignal(input, init);
    const signal = parentSignal
      ? AbortSignal.any([parentSignal, timeoutSignal])
      : timeoutSignal;
    return nativeFetch(input, { ...init, signal });
  };
};
