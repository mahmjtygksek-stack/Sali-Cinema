type TmdbTransportOptions = {
  signal?: AbortSignal;
};

const TMDB_API_BASE = "https://api.themoviedb.org/3";

const responseError = (prefix: string, response: Response) => (
  new Error(`${prefix}: ${response.status} ${response.statusText}`)
);

/**
 * TMDb reads use the local SALI backend first. This avoids renderer CORS/DNS
 * differences and keeps the production token out of the browser request.
 * A direct request remains as a development fallback when Vite runs alone.
 */
export async function fetchTmdbJson<T>(
  path: string,
  directToken = "",
  options: TmdbTransportOptions = {}
): Promise<T> {
  let proxyFailure: unknown = null;

  if (typeof window !== "undefined" && /^https?:$/i.test(window.location.protocol)) {
    try {
      const response = await fetch(`/api/tmdb?path=${encodeURIComponent(path)}`, {
        signal: options.signal,
        headers: { accept: "application/json" }
      });
      const contentType = response.headers.get("content-type") || "";
      if (response.ok && contentType.includes("application/json")) {
        return response.json() as Promise<T>;
      }
      if (response.status !== 404 || contentType.includes("application/json")) {
        proxyFailure = responseError("SALI TMDb proxy request failed", response);
      }
    } catch (error) {
      if (options.signal?.aborted) throw error;
      proxyFailure = error;
    }
  }

  if (!directToken) {
    if (proxyFailure instanceof Error) throw proxyFailure;
    throw new Error("TMDb bağlantısı yapılandırılmamış.");
  }

  const response = await fetch(`${TMDB_API_BASE}${path}`, {
    signal: options.signal,
    headers: {
      Authorization: `Bearer ${directToken}`,
      accept: "application/json"
    }
  });
  if (!response.ok) throw responseError("TMDb request failed", response);
  return response.json() as Promise<T>;
}
