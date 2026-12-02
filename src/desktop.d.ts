export {};

type SaliDesktopState = {
  isDesktop: boolean;
  isFullscreen: boolean;
  isMaximized: boolean;
  zoomFactor: number;
  platform: string;
  version: string;
  dataPath: string;
};

type SaliMediaBridgeState = {
  status: string;
  tokenConfigured?: boolean;
  zurgReady?: boolean;
  mountReady?: boolean;
  nativePlayerReady?: boolean;
  nativePlayerActive?: boolean;
  nativePlayerEmbedded?: boolean;
  cacheRoot?: string;
  cacheMaxGb?: number;
  mountPath?: string;
  error?: string;
};

declare global {
  interface Window {
    saliDesktop?: {
      isDesktop: boolean;
      getState: () => Promise<SaliDesktopState>;
      toggleFullscreen: () => Promise<SaliDesktopState>;
      setFullscreen: (value: boolean) => Promise<SaliDesktopState>;
      minimize: () => Promise<boolean>;
      quit: () => Promise<boolean>;
      getMediaBridgeState: () => Promise<SaliMediaBridgeState>;
      configureMediaBridge: (token: string) => Promise<SaliMediaBridgeState>;
      dropPersonalMedia: (files: File[]) => Promise<{ ok: boolean }>;
      choosePersonalMedia: (folder: boolean) => Promise<{ cancelled?: boolean; ids?: string[]; added?: number; truncated?: boolean; openId?: string }>;
      refreshPersonalMedia: () => Promise<{ errors: string[] }>;
      playNative: (request: {
        sessionId: string;
        title: string;
        tmdbId?: number;
        type?: "movie" | "show";
        originalTitle?: string;
        year?: number;
        seasonNumber?: number;
        episodeNumber?: number;
        startSeconds?: number;
        runtimeSeconds?: number;
        previewImage?: string;
      }) => Promise<{ ok: boolean; code?: number; embedded?: boolean }>;
      stopNative: () => Promise<boolean>;
      onStateChanged: (listener: (state: SaliDesktopState) => void) => () => void;
      onMediaBridgeStateChanged: (listener: (state: SaliMediaBridgeState) => void) => () => void;
    };
  }
}
