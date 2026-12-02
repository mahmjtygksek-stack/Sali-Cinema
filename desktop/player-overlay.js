(() => {
  const api = window.saliPlayer;
  const shell = document.getElementById("player-shell");
  const controls = shell.querySelector(".player-controls");
  const titleNode = document.getElementById("media-title");
  const metaNode = document.getElementById("media-meta");
  const timeline = document.getElementById("timeline");
  const timelineHover = document.getElementById("timeline-hover");
  const timelineHoverTime = document.getElementById("timeline-hover-time");
  const timelinePreviewFallback = document.getElementById("timeline-preview-fallback");
  const timelinePreviewSprites = [
    document.getElementById("timeline-preview-sprite-a"),
    document.getElementById("timeline-preview-sprite-b")
  ];
  const currentTimeNode = document.getElementById("current-time");
  const durationTimeNode = document.getElementById("duration-time");
  const remainingTimeNode = document.getElementById("remaining-time");
  const playButton = document.getElementById("play-button");
  const playIcon = document.getElementById("play-icon");
  const centerPlay = document.getElementById("center-play");
  const audioLabel = document.getElementById("audio-label");
  const audioButton = document.getElementById("audio-button");
  const audioMenu = document.getElementById("audio-menu");
  const audioOptions = document.getElementById("audio-options");
  const subtitleLabel = document.getElementById("subtitle-label");
  const subtitleButton = document.getElementById("subtitle-button");
  const subtitleMenu = document.getElementById("subtitle-menu");
  const subtitleOptions = document.getElementById("subtitle-options");
  const subtitleImportButton = document.getElementById("subtitle-import-button");
  const subtitleImportStatus = document.getElementById("subtitle-import-status");
  const subtitleSync = document.getElementById("subtitle-sync");
  const subtitleDelayLabel = document.getElementById("subtitle-delay-label");
  const subtitleEarlierButton = document.getElementById("subtitle-earlier-button");
  const subtitleLaterButton = document.getElementById("subtitle-later-button");
  const subtitleResetButton = document.getElementById("subtitle-reset-button");
  const speedLabel = document.getElementById("speed-label");
  const qualityLabel = document.getElementById("quality-label");
  const codecLabel = document.getElementById("codec-label");
  const toast = document.getElementById("toast");
  const skipIntroButton = document.getElementById("skip-intro-button");
  const sourceButton = document.getElementById("source-button");
  const sourceMenu = document.getElementById("source-menu");
  const fitButton = document.getElementById("fit-button");
  const pipButton = document.getElementById("pip-button");
  const fullscreenButton = document.getElementById("fullscreen-button");
  const muteButton = document.getElementById("mute-button");
  const volumeSlider = document.getElementById("volume-slider");
  const videoColorButton = document.getElementById("video-color-button");
  const videoColorMenu = document.getElementById("video-color-menu");
  const videoColorResetButton = document.getElementById("video-color-reset-button");
  const videoColorStatus = document.getElementById("video-color-status");
  const videoColorKeys = ["saturation", "hue", "brightness", "contrast"];
  const videoColorSliders = Object.fromEntries(videoColorKeys.map((key) => [key, document.getElementById(`video-color-${key}`)]));
  const videoColorOutputs = Object.fromEntries(videoColorKeys.map((key) => [key, document.getElementById(`video-color-${key}-value`)]));

  const query = new URLSearchParams(window.location.search);
  const requestedSessionId = query.get("sessionId") || "";
  const requestedTitle = query.get("title") || "Sali Cinema";
  const requestedPreviewImage = query.get("previewImage") || "";
  const previewFrameBase = query.get("previewFrameBase") || "";
  const requestedTmdbId = Number(query.get("tmdbId") ?? NaN);
  const requestedMediaType = query.get("mediaType") || "movie";
  const requestedOriginalTitle = query.get("originalTitle") || "";
  const requestedYear = Math.max(0, Number(query.get("year")) || 0);
  const requestedPosterUrl = query.get("posterUrl") || requestedPreviewImage;
  const requestedRuntimeSeconds = Math.max(0, Number(query.get("runtimeSeconds")) || 0);
  const requestedSeasonNumber = Number(query.get("seasonNumber") ?? NaN);
  const requestedEpisodeNumber = Number(query.get("episodeNumber") ?? NaN);
  // Renderer/local-storage timing is not source-bound evidence. Only the
  // backend's result for this native session may enable the existing button.
  let introWindow = null;
  let introSnapshot = null;
  const introSourcePaths = new Map();
  let introSeekPending = false;
  let introSkipTarget = null;
  let introPreviousPosition = null;
  titleNode.textContent = requestedTitle;
  document.getElementById("media-year").textContent = requestedYear > 0 ? String(requestedYear) : "";
  document.getElementById("episodes-button").hidden = requestedMediaType !== "show" && requestedMediaType !== "tv";
  document.getElementById("control-title").textContent = requestedTitle;
  document.getElementById("source-provider-label").textContent = query.get("sourceLabel") || "";
  document.getElementById("source-filename-label").textContent = query.get("sourceFilename") || requestedTitle;

  let latestSnapshot = null;
  let polling = false;
  let seeking = false;
  let openTrackMenuType = "";
  let trackSelectionPending = false;
  let subtitleImportPending = false;
  let subtitleDelayAcknowledged = null;
  let subtitleDelayTarget = null;
  let pendingSubtitleDelay = null;
  let subtitleDelayWritePromise = null;
  let subtitleDelayWriteSessionKey = "";
  let subtitleDelaySessionKey = "";
  let subtitleMediaSessionKey = "";
  let subtitleMediaGeneration = 0;
  let subtitleDelayGeneration = 0;
  let subtitleDelayRevision = 0;
  let storyboardRequested = false;
  let storyboardPollTimer = 0;
  let storyboardManifest = null;
  let storyboardReady = false;
  let storyboardLoadGeneration = 0;
  let activeSpriteLayer = 0;
  let activePreviewFrameIndex = -1;
  let activePreviewSheetIndex = -1;
  let timelinePointerInside = false;
  let lastTimelinePointerX = 0;
  let storyboardRenderCount = 0;
  let storyboardRequestCount = 0;
  let previewPositionFrame = 0;
  let previewPositionCurrent = null;
  let previewPositionTarget = 0;
  let previewFallbackReady = false;
  let previewFrameRequestTimer = 0;
  let previewFrameRequestGeneration = 0;
  let previewFrameBucket = -1;
  let previewFrameNetworkRequests = 0;
  let controlsTimer = 0;
  let toastTimer = 0;
  let subtitleLifted = null;
  let subtitleLiftKey = null;
  let subtitlePositionCommand = Promise.resolve();
  let relativeSeekTimer = 0;
  let pendingRelativeSeekSeconds = 0;
  let pendingRelativeSeekBase = null;
  let lastProgressReportAt = 0;
  let lastProgressReportPosition = 0;
  let volumeEditing = false;
  let pendingVolume = null;
  let volumeTimer = 0;
  let volumeWritePromise = null;
  let volumeRevision = 0;
  let mutePending = false;
  let windowModePending = false;
  let videoColorAcknowledged = null;
  let videoColorTarget = null;
  let pendingVideoColor = null;
  let videoColorTimer = 0;
  let videoColorWritePromise = null;
  let videoColorWriteGeneration = 0;
  let videoColorSessionKey = "";
  let videoColorGeneration = 0;
  let videoColorRevision = 0;
  let videoColorEditing = false;

  timeline.dataset.previewMode = "storyboard-sprite";
  timeline.dataset.hoverNetworkRequests = "0";
  timeline.dataset.storyboardReady = "false";

  if (requestedPreviewImage) {
    timelinePreviewFallback.addEventListener("load", () => {
      previewFallbackReady = timelinePreviewFallback.naturalWidth > 0;
      timelinePreviewFallback.classList.toggle("is-visible", previewFallbackReady);
      if (timelinePointerInside) updateTimelineHover({ clientX: lastTimelinePointerX });
    });
    timelinePreviewFallback.addEventListener("error", () => {
      previewFallbackReady = false;
      timelinePreviewFallback.classList.remove("is-visible");
    });
    timelinePreviewFallback.src = requestedPreviewImage;
  }

  const formatTime = (rawSeconds) => {
    const seconds = Math.max(0, Math.floor(Number(rawSeconds) || 0));
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remainder = seconds % 60;
    if (hours > 0) {
      return `${hours}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
    }
    return `${minutes}:${String(remainder).padStart(2, "0")}`;
  };

  const showToast = (message) => {
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("show"), 1300);
  };

  const updateTimelineVisual = (position, duration) => {
    const safeDuration = Math.max(0, Number(duration) || 0);
    const safePosition = Math.max(0, Math.min(safeDuration || Number.MAX_SAFE_INTEGER, Number(position) || 0));
    const ratio = safeDuration > 0 ? safePosition / safeDuration : 0;
    const percent = Math.max(0, Math.min(100, ratio * 100));
    timeline.style.setProperty("--progress", `${percent}%`);
    timeline.parentElement.style.setProperty("--position-x", `${4.5 + Math.max(0, timeline.clientWidth - 9) * ratio}px`);
    durationTimeNode.textContent = formatTime(safeDuration);
    timeline.setAttribute("aria-valuetext", `${formatTime(safePosition)} / ${formatTime(safeDuration)}`);
  };

  const setSubtitleLifted = (lifted) => {
    const nextValue = Boolean(lifted);
    if (!api?.command) return;
    let value = nextValue;
    let margin = nextValue ? 170 : 48;
    const height = Number(shell.clientHeight);
    const top = Number(controls?.offsetTop);
    if (nextValue && height > 0 && Number.isFinite(height) && top >= 0 && top < height) {
      // offsetTop ignores the reveal animation's transform. MPV converts its
      // 720px subtitle margin using the existing 0.72 text scale.
      const clearanceRatio = Math.min(1, (height - top + 16) / height);
      margin = Math.min(1000, Math.max(170, Math.ceil(720 * clearanceRatio / 0.72)));
      value = { lifted: true, clearanceRatio };
    }
    const nextKey = `${nextValue}:${margin}`;
    if (subtitleLiftKey === nextKey) return;
    subtitleLifted = nextValue;
    subtitleLiftKey = nextKey;
    subtitlePositionCommand = subtitlePositionCommand
      .then(() => api.command("set-subtitle-lifted", value))
      .catch(() => {
        // MPV's IPC pipe can still be opening during the first overlay frame.
        if (subtitleLiftKey === nextKey) {
          subtitleLifted = null;
          subtitleLiftKey = null;
        }
      });
  };

  const refreshSubtitleLift = () => {
    if (shell.classList.contains("controls-visible")) setSubtitleLifted(true);
  };

  const revealControls = ({ persistent = false } = {}) => {
    shell.classList.add("controls-visible");
    setSubtitleLifted(true);
    clearTimeout(controlsTimer);
    if (persistent || latestSnapshot?.paused || openTrackMenuType || seeking || volumeEditing || volumeWritePromise || timelinePointerInside || shell.querySelector(":focus-visible")) return;
    controlsTimer = window.setTimeout(() => {
      if (openTrackMenuType || seeking || volumeEditing || volumeWritePromise || timelinePointerInside || shell.querySelector(":focus-visible")) return;
      shell.classList.remove("controls-visible");
      setSubtitleLifted(false);
    }, 3600);
  };

  const hideControls = () => {
    if (latestSnapshot?.paused || openTrackMenuType || seeking || volumeEditing || volumeWritePromise) return;
    clearTimeout(controlsTimer);
    shell.classList.remove("controls-visible");
    setSubtitleLifted(false);
  };

  const getTrackLabel = (type, selectedId, fallback) => {
    const tracks = Array.isArray(latestSnapshot?.tracks) ? latestSnapshot.tracks : [];
    const selected = tracks.find((track) => (
      track?.type === type
      && String(track?.id) === String(selectedId)
    ));
    if (!selected) return fallback;
    const language = String(selected.lang || "").trim().toUpperCase();
    const title = String(selected.title || "").trim();
    return title || language || fallback;
  };

  const languageNames = {
    tr: "Türkçe",
    tur: "Türkçe",
    en: "İngilizce",
    eng: "İngilizce",
    ru: "Rusça",
    rus: "Rusça",
    de: "Almanca",
    deu: "Almanca",
    ger: "Almanca",
    fr: "Fransızca",
    fra: "Fransızca",
    fre: "Fransızca",
    es: "İspanyolca",
    spa: "İspanyolca",
    it: "İtalyanca",
    ita: "İtalyanca",
    ja: "Japonca",
    jpn: "Japonca"
  };

  const getLanguageName = (language = "") => {
    const normalized = String(language || "").trim().toLowerCase();
    return languageNames[normalized] || normalized.toUpperCase();
  };

  const isSubtitleDisabled = (snapshot = latestSnapshot) => (
    snapshot?.subtitleId === false
    || snapshot?.subtitleId === "no"
    || snapshot?.subtitleId === null
    || snapshot?.subtitleId === undefined
    || snapshot?.subtitleVisible === false
  );

  const getSubtitleMediaSessionKey = (snapshot) => snapshot?.active
    ? `${String(snapshot.sessionId || "")}|${String(snapshot.mediaPath || "")}`.replace(/^\|$/, "")
    : "";

  const getSubtitleDelaySessionKey = (snapshot) => {
    const mediaKey = getSubtitleMediaSessionKey(snapshot);
    return mediaKey && typeof snapshot?.subtitleSyncKey === "string" && /^[a-f0-9]{64}$/i.test(snapshot.subtitleSyncKey)
      ? `${mediaKey}|${snapshot.subtitleSyncKey}` : "";
  };

  const getKnownSubtitleDelay = (snapshot) => (
    typeof snapshot?.subtitleDelay === "number" && Number.isFinite(snapshot.subtitleDelay)
    && Math.abs(snapshot.subtitleDelay) <= 120 ? snapshot.subtitleDelay : null
  );

  const canAdjustSubtitleDelay = () => Boolean(
    api?.command && latestSnapshot?.active && subtitleDelaySessionKey
    && getSubtitleDelaySessionKey(latestSnapshot) === subtitleDelaySessionKey
    && !isSubtitleDisabled() && subtitleDelayAcknowledged !== null
    && !subtitleImportPending && !trackSelectionPending
    && (!subtitleDelayWritePromise || subtitleDelayWriteSessionKey === `${subtitleDelayGeneration}|${subtitleDelaySessionKey}`)
  );

  const updateSubtitleDelayControls = () => {
    const enabled = canAdjustSubtitleDelay();
    const target = subtitleDelayTarget ?? subtitleDelayAcknowledged;
    subtitleEarlierButton.disabled = !enabled || target <= -120;
    subtitleLaterButton.disabled = !enabled || target >= 120;
    subtitleResetButton.disabled = !enabled || target === 0;
    const focused = document.activeElement;
    if ([subtitleEarlierButton, subtitleLaterButton, subtitleResetButton].includes(focused) && focused.disabled) {
      const nextFocus = [subtitleEarlierButton, subtitleLaterButton, subtitleResetButton, subtitleImportButton]
        .find((button) => !button.disabled) || subtitleMenu.querySelector(".track-option:not(:disabled)") || subtitleButton;
      nextFocus.focus({ preventScroll: true });
    }
    subtitleSync.setAttribute("aria-busy", String(Boolean(subtitleDelayWritePromise)));
    const label = subtitleDelayAcknowledged === null
      ? "— sn"
      : `${new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 3, signDisplay: "always" }).format(subtitleDelayAcknowledged)} sn`;
    if (subtitleDelayLabel.textContent !== label) subtitleDelayLabel.textContent = label;
    subtitleDelayLabel.setAttribute("aria-label", `Altyazı gecikmesi: ${label}`);
  };

  const updateSubtitleDelaySnapshot = (snapshot, { allowSubtitleDelay = true } = {}) => {
    const mediaKey = getSubtitleMediaSessionKey(snapshot);
    const mediaChanged = mediaKey !== subtitleMediaSessionKey;
    if (mediaChanged) {
      subtitleMediaSessionKey = mediaKey;
      subtitleMediaGeneration += 1;
    }
    const key = getSubtitleDelaySessionKey(snapshot);
    if (mediaChanged || key !== subtitleDelaySessionKey) {
      subtitleDelayGeneration += 1;
      subtitleDelayRevision += 1;
      subtitleDelaySessionKey = key;
      subtitleDelayTarget = null;
      pendingSubtitleDelay = null;
      subtitleDelayAcknowledged = key ? getKnownSubtitleDelay(snapshot) : null;
    } else if (allowSubtitleDelay && !subtitleDelayWritePromise && pendingSubtitleDelay === null) {
      subtitleDelayAcknowledged = key ? getKnownSubtitleDelay(snapshot) : null;
    }
    updateSubtitleDelayControls();
  };

  const neutralVideoColor = () => ({ saturation: 0, hue: 0, brightness: 0, contrast: 0 });

  const getKnownVideoColor = (value) => videoColorKeys.every((key) => (
    typeof value?.[key] === "number" && Number.isFinite(value[key]) && Math.abs(value[key]) <= 100
  )) ? Object.fromEntries(videoColorKeys.map((key) => [key, value[key]])) : null;

  const getVideoColorSessionKey = (snapshot) => snapshot?.active
    ? `${String(snapshot.sessionId || "")}|${String(snapshot.mediaPath || "")}`.replace(/^\|$/, "") : "";

  const canAdjustVideoColor = () => Boolean(
    api?.command && latestSnapshot?.active && videoColorSessionKey && videoColorAcknowledged
    && getVideoColorSessionKey(latestSnapshot) === videoColorSessionKey
    && (!videoColorWritePromise || videoColorWriteGeneration === videoColorGeneration)
  );

  const updateVideoColorControls = () => {
    const enabled = canAdjustVideoColor();
    const values = videoColorTarget || videoColorAcknowledged || neutralVideoColor();
    videoColorButton.disabled = !enabled;
    videoColorResetButton.disabled = !enabled;
    videoColorMenu.setAttribute("aria-busy", String(Boolean(videoColorWritePromise)));
    videoColorKeys.forEach((key) => {
      const slider = videoColorSliders[key];
      const label = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2, signDisplay: "exceptZero" }).format(values[key]);
      slider.disabled = !enabled;
      const position = String(Math.round(values[key]));
      if (slider.value !== position) slider.value = position;
      slider.setAttribute("aria-valuetext", label);
      if (videoColorOutputs[key].textContent !== label) videoColorOutputs[key].textContent = label;
    });
  };

  const updateVideoColorSnapshot = (snapshot, { allowVideoColor = true } = {}) => {
    if (!allowVideoColor) return;
    const key = getVideoColorSessionKey(snapshot);
    if (key !== videoColorSessionKey) {
      videoColorSessionKey = key;
      videoColorGeneration += 1;
      videoColorRevision += 1;
      clearTimeout(videoColorTimer);
      videoColorTimer = 0;
      pendingVideoColor = videoColorTarget = null;
      videoColorEditing = false;
      videoColorAcknowledged = key ? getKnownVideoColor(snapshot?.videoColor) : null;
      videoColorStatus.textContent = "";
    } else if (!videoColorEditing && !videoColorWritePromise && pendingVideoColor === null && !videoColorTimer) {
      videoColorAcknowledged = key ? getKnownVideoColor(snapshot?.videoColor) : null;
    }
    updateVideoColorControls();
  };

  const closeTrackMenus = ({ restoreFocus = false } = {}) => {
    const closingType = openTrackMenuType;
    openTrackMenuType = "";
    audioMenu.hidden = true;
    subtitleMenu.hidden = true;
    sourceMenu.hidden = true;
    videoColorMenu.hidden = true;
    audioButton.setAttribute("aria-expanded", "false");
    subtitleButton.setAttribute("aria-expanded", "false");
    sourceButton.setAttribute("aria-expanded", "false");
    videoColorButton.setAttribute("aria-expanded", "false");
    if (restoreFocus && closingType) {
      (closingType === "audio" ? audioButton : closingType === "source" ? sourceButton : closingType === "video-color" ? videoColorButton : subtitleButton).focus({ preventScroll: true });
    }
    updateIntroButton(introSnapshot, Number(introSnapshot?.position) || 0);
  };

  // Keep menus inside the native overlay even at Windows display scaling or
  // with many tracks. The option list scrolls; a cramped subtitle menu can
  // also scroll its fixed sections so import and sync remain reachable.
  const positionTrackMenu = () => {
    if (!openTrackMenuType) return;
    const menu = openTrackMenuType === "audio" ? audioMenu : openTrackMenuType === "source" ? sourceMenu : openTrackMenuType === "video-color" ? videoColorMenu : subtitleMenu;
    const anchor = menu.parentElement.getBoundingClientRect();
    menu.style.setProperty("--menu-max-height", `${Math.min(500, Math.max(100, anchor.top - 34))}px`);
    menu.style.setProperty("--menu-shift", "0px");
    const bounds = menu.getBoundingClientRect();
    const shift = bounds.left < 16 ? bounds.left - 16 : Math.max(0, bounds.right - innerWidth + 16);
    menu.style.setProperty("--menu-shift", `${shift}px`);
  };

  const moveTrackOptionFocus = (option, movement) => {
    const menu = option.closest("[role='menu']");
    const options = Array.from(menu?.querySelectorAll(".subtitle-import-button:not(:disabled), .subtitle-sync-button:not(:disabled), .track-option:not(:disabled)") || []);
    const currentIndex = options.indexOf(option);
    if (currentIndex < 0 || options.length === 0) return;
    const nextIndex = movement === "first"
      ? 0
      : movement === "last"
        ? options.length - 1
        : (currentIndex + movement + options.length) % options.length;
    options[nextIndex]?.focus({ preventScroll: true });
    options[nextIndex]?.scrollIntoView({ block: "nearest" });
  };

  const createTrackOption = ({ type, track = null, disabled = false }) => {
    const option = document.createElement("button");
    option.type = "button";
    option.className = "track-option";
    option.setAttribute("role", "menuitemradio");
    const trackId = disabled ? "no" : String(track?.id ?? "");
    option.dataset.trackId = trackId;

    const selected = type === "audio"
      ? String(latestSnapshot?.audioId) === trackId
      : disabled
        ? isSubtitleDisabled()
        : !isSubtitleDisabled() && String(latestSnapshot?.subtitleId) === trackId;
    option.classList.toggle("is-selected", selected);
    option.setAttribute("aria-checked", String(selected));

    const check = document.createElement("span");
    check.className = "track-option-check";
    check.textContent = "✓";

    const copy = document.createElement("span");
    copy.className = "track-option-copy";
    const title = document.createElement("span");
    title.className = "track-option-title";
    const detail = document.createElement("span");
    detail.className = "track-option-detail";

    if (disabled) {
      title.textContent = "Kapalı";
      detail.textContent = "Altyazıyı gösterme";
    } else {
      const language = getLanguageName(track?.lang);
      const trackTitle = String(track?.title || "").trim();
      const codec = String(track?.codecProfile || track?.codec || "").trim().toUpperCase();
      title.textContent = language || trackTitle || `${type === "audio" ? "Ses" : "Altyazı"} ${trackId}`;
      detail.textContent = [
        trackTitle && trackTitle !== title.textContent ? trackTitle : "",
        codec,
        track?.external ? "Harici" : "Gömülü"
      ].filter(Boolean).join("  •  ");
    }

    option.append(check, copy);
    copy.append(title, detail);
    option.addEventListener("keydown", (event) => {
      if (event.key === "ArrowDown" || event.key === "ArrowRight") {
        event.preventDefault();
        event.stopPropagation();
        moveTrackOptionFocus(option, 1);
      } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
        event.preventDefault();
        event.stopPropagation();
        moveTrackOptionFocus(option, -1);
      } else if (event.key === "Home" || event.key === "End") {
        event.preventDefault();
        event.stopPropagation();
        moveTrackOptionFocus(option, event.key === "Home" ? "first" : "last");
      } else if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        event.stopPropagation();
        option.click();
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeTrackMenus({ restoreFocus: true });
        revealControls();
      }
    });
    option.addEventListener("click", async () => {
      if (trackSelectionPending) return;
      trackSelectionPending = true;
      if (type === "sub") updateSubtitleDelaySnapshot({ ...latestSnapshot, subtitleSyncKey: "" });
      updateSubtitleDelayControls();
      const menu = option.closest("[role='menu']");
      menu.querySelectorAll("button").forEach((button) => { button.disabled = true; });
      const action = type === "audio" ? "set-audio" : "set-subtitle";
      const value = disabled ? "no" : track?.id;
      const ok = await issueCommand(action, value, disabled ? "Altyazı kapatıldı" : `${title.textContent} seçildi`);
      trackSelectionPending = false;
      await pollStatus();
      menu.querySelectorAll("button").forEach((button) => { button.disabled = false; });
      updateSubtitleDelayControls();
      if (ok && openTrackMenuType === type) closeTrackMenus({ restoreFocus: true });
      else if (!ok && openTrackMenuType === type) option.focus({ preventScroll: true });
      revealControls();
    });
    return option;
  };

  const renderTrackMenu = (type) => {
    const target = type === "audio" ? audioOptions : subtitleOptions;
    const tracks = (Array.isArray(latestSnapshot?.tracks) ? latestSnapshot.tracks : [])
      .filter((track) => track?.type === type);
    target.replaceChildren();
    if (type === "sub") target.append(createTrackOption({ type, disabled: true }));
    tracks.forEach((track) => target.append(createTrackOption({ type, track })));
    if (tracks.length === 0) {
      const empty = document.createElement("div");
      empty.className = "track-option-empty";
      empty.textContent = type === "audio" ? "Ses seçeneği bulunamadı" : "Altyazı bulunamadı";
      target.append(empty);
    }
  };

  const toggleTrackMenu = (type) => {
    if (trackSelectionPending || subtitleImportButton.disabled) return;
    const menu = type === "audio" ? audioMenu : subtitleMenu;
    const button = type === "audio" ? audioButton : subtitleButton;
    if (openTrackMenuType === type && !menu.hidden) {
      closeTrackMenus({ restoreFocus: true });
      revealControls();
      return;
    }
    closeTrackMenus();
    renderTrackMenu(type);
    openTrackMenuType = type;
    skipIntroButton.hidden = true;
    menu.hidden = false;
    timelineHover.classList.remove("is-visible");
    timelineHover.setAttribute("aria-hidden", "true");
    button.setAttribute("aria-expanded", "true");
    positionTrackMenu();
    revealControls({ persistent: true });
    window.requestAnimationFrame(() => {
      const selectedOption = menu.querySelector(".track-option.is-selected")
        || menu.querySelector(".track-option");
      selectedOption?.focus({ preventScroll: true });
      selectedOption?.scrollIntoView({ block: "nearest" });
    });
  };

  const scheduleStoryboardPoll = (delay = 2500) => {
    clearTimeout(storyboardPollTimer);
    storyboardPollTimer = window.setTimeout(() => {
      void refreshStoryboard(false);
    }, delay);
  };

  const preloadStoryboardImage = (url) => new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    image.addEventListener("load", () => resolve(image), { once: true });
    image.addEventListener("error", () => reject(new Error("Storyboard sprite yuklenemedi.")), { once: true });
    image.src = url;
  });

  const installStoryboard = async (manifest) => {
    if (!manifest?.ready || !Array.isArray(manifest.sheets) || manifest.sheets.length === 0) return false;
    const generation = ++storyboardLoadGeneration;
    try {
      const images = await Promise.all(manifest.sheets.map((sheet) => preloadStoryboardImage(sheet.url)));
      if (generation !== storyboardLoadGeneration) return false;
      storyboardManifest = {
        ...manifest,
        sheets: manifest.sheets.map((sheet, index) => ({ ...sheet, image: images[index] }))
      };
      storyboardReady = true;
      activePreviewFrameIndex = -1;
      activePreviewSheetIndex = -1;
      timeline.dataset.storyboardReady = "true";
      if (timelinePointerInside) updateTimelineHover({ clientX: lastTimelinePointerX });
      return true;
    } catch {
      if (generation === storyboardLoadGeneration) {
        storyboardManifest = null;
        storyboardReady = false;
        timeline.dataset.storyboardReady = "false";
      }
      return false;
    }
  };

  const refreshStoryboard = async (prepare = false) => {
    if (!api || storyboardReady) return;
    const duration = Math.max(0, Number(latestSnapshot?.duration) || Number(timeline.max) || 0);
    if (duration < 1) return;
    try {
      storyboardRequestCount += 1;
      const result = prepare
        ? await api.prepareStoryboard?.(duration)
        : await api.getStoryboard?.();
      if (result?.ok && result?.ready && result?.manifest) {
        if (await installStoryboard(result.manifest)) return;
      }
      scheduleStoryboardPoll(result?.status === "error" ? 7000 : 2500);
    } catch {
      scheduleStoryboardPoll(5000);
    }
  };

  const checkStoryboardCache = () => {
    if (storyboardRequested) return;
    storyboardRequested = true;
    window.setTimeout(() => void refreshStoryboard(false), 250);
  };

  const getVerifiedIntroWindow = (snapshot) => {
    if (!["show", "tv"].includes(requestedMediaType)
      || !Number.isInteger(requestedTmdbId) || requestedTmdbId <= 0
      || !Number.isInteger(requestedSeasonNumber) || requestedSeasonNumber < 0
      || !Number.isInteger(requestedEpisodeNumber) || requestedEpisodeNumber < 1
      || !requestedSessionId || !snapshot?.active || snapshot.pathStable !== true
      || String(snapshot.sessionId || "") !== requestedSessionId) return null;
    const result = snapshot.episodeIntro;
    const mediaPath = String(snapshot.mediaPath || "");
    if (result?.status !== "ready" || result.sessionId !== requestedSessionId
      || typeof result.sourceKey !== "string" || !/^[a-f0-9]{64}$/i.test(result.sourceKey)
      || !mediaPath) return null;
    const value = result.intro;
    const duration = snapshot.duration;
    if (!value || !["chapter", "audio-fingerprint"].includes(value.source)
      || !Number.isFinite(value.confidence) || value.confidence < 0.9 || value.confidence > 1
      || !Number.isFinite(duration) || duration <= 0
      || !Number.isFinite(value.start) || !Number.isFinite(value.end)
      || value.start < 0 || value.end > Math.min(duration, 600, duration * 0.25)
      || value.end - value.start < 10 || value.end - value.start > 180) return null;
    const knownPath = introSourcePaths.get(result.sourceKey);
    if (knownPath && knownPath !== mediaPath) return null;
    introSourcePaths.set(result.sourceKey, mediaPath);
    return { showFrom: value.start, skipTo: value.end, sourceKey: result.sourceKey };
  };

  const updateIntroButton = (snapshot, position) => {
    introSnapshot = snapshot;
    introWindow = getVerifiedIntroWindow(snapshot);
    if (!introWindow || introSkipTarget?.sourceKey !== introWindow.sourceKey
      || position >= introSkipTarget?.end
      || (introPreviousPosition !== null && position < introPreviousPosition - 0.5)) introSkipTarget = null;
    introPreviousPosition = Number.isFinite(position) ? position : null;
    const show = Boolean(
      introWindow
      && !introSeekPending && !introSkipTarget && !seeking && !pendingRelativeSeekSeconds
      && !openTrackMenuType && !subtitleImportPending
      && Number.isFinite(position)
      && position >= Number(introWindow.showFrom)
      && position < Number(introWindow.skipTo)
    );
    skipIntroButton.hidden = !show;
  };

  const updateInterface = (snapshot, { allowVolume = true, allowSubtitleDelay = true, allowVideoColor = true } = {}) => {
    latestSnapshot = snapshot;
    updateSubtitleDelaySnapshot(snapshot, { allowSubtitleDelay });
    updateVideoColorSnapshot(snapshot, { allowVideoColor });
    const duration = Math.max(0, Number(snapshot?.duration) || 0);
    const position = Math.max(0, Math.min(duration || Number.MAX_SAFE_INTEGER, Number(snapshot?.position) || 0));
    const paused = Boolean(snapshot?.paused);

    updateIntroButton(snapshot, position);

    if (duration > 0) {
      // Cached sprites are free to load immediately. Never build a missing
      // storyboard while a movie is playing: on a 4K REMUX that opens hundreds
      // of random FFmpeg reads and can starve a real seek for minutes. Missing
      // sprites are prepared outside the active playback path.
      checkStoryboardCache();
    }

    if (!seeking) {
      timeline.max = String(Math.max(1, duration));
      timeline.value = String(position);
      updateTimelineVisual(position, duration);
      currentTimeNode.textContent = formatTime(position);
      remainingTimeNode.textContent = `-${formatTime(Math.max(0, duration - position))}`;
    }

    playIcon.classList.toggle("is-paused", paused);
    playButton.setAttribute("aria-label", paused ? "Oynat" : "Duraklat");
    centerPlay.classList.toggle("is-hidden", !paused);
    if (paused) revealControls({ persistent: true });

    const width = Number(snapshot?.videoWidth) || 0;
    const height = Number(snapshot?.videoHeight) || 0;
    const codec = String(snapshot?.videoFormat || "").toUpperCase();
    const resolution = width >= 3500 || height >= 2000
      ? "4K UHD"
      : width >= 1900 || height >= 1000
        ? "1080P"
        : width > 0 || height > 0 ? `${height || width}P` : "Video";
    qualityLabel.textContent = resolution;
    codecLabel.textContent = codec || "DIRECT";
    metaNode.textContent = [
      resolution,
      codec,
      "Kayıpsız doğrudan oynatma"
    ].filter(Boolean).join("  •  ");

    const selectedAudio = getTrackLabel("audio", snapshot?.audioId, "Otomatik");
    const subtitleEnabled = !isSubtitleDisabled(snapshot);
    const selectedSubtitle = snapshot?.subtitleId === false || snapshot?.subtitleId === "no"
      ? "Kapalı"
      : getTrackLabel("sub", snapshot?.subtitleId, snapshot?.subtitleVisible ? "Açık" : "Kapalı");
    audioLabel.textContent = selectedAudio;
    subtitleLabel.textContent = selectedSubtitle;
    audioButton.setAttribute("aria-label", `Ses: ${selectedAudio}`);
    subtitleButton.setAttribute("aria-label", `Altyazı: ${selectedSubtitle}`);
    audioButton.title = `Ses: ${selectedAudio}`;
    subtitleButton.title = `Altyazı: ${selectedSubtitle}`;
    subtitleButton.classList.toggle("is-enabled", subtitleEnabled);
    const speed = Math.max(0.25, Number(snapshot?.speed) || 1);
    speedLabel.textContent = `${Number.isInteger(speed) ? speed : speed.toFixed(2).replace(/0$/, "")}×`;
    document.getElementById("speed-button").title = `Oynatma hızı: ${speedLabel.textContent}`;
    document.getElementById("speed-button").setAttribute("aria-label", `Oynatma hızı: ${speedLabel.textContent}`);
    if (allowVolume && !volumeEditing && !volumeWritePromise && !mutePending && pendingVolume === null && !volumeTimer) {
      if (typeof snapshot?.volume === "number" && Number.isFinite(snapshot.volume)) {
        volumeSlider.value = String(Math.max(0, Math.min(200, snapshot.volume)));
        volumeSlider.style.setProperty("--volume-position", `${Number(volumeSlider.value) / 2}%`);
        volumeSlider.setAttribute("aria-valuetext", `%${Math.round(Number(volumeSlider.value))}`);
      }
      if (typeof snapshot?.muted === "boolean") {
        const muted = snapshot.muted || snapshot.volume === 0;
        muteButton.classList.toggle("is-muted", muted);
        muteButton.setAttribute("aria-pressed", String(snapshot.muted));
        muteButton.setAttribute("aria-label", snapshot.muted ? "Sesi aç" : "Sesi kapat");
        muteButton.title = snapshot.muted ? "Sesi aç" : "Sesi kapat";
      }
    }
    const cover = snapshot?.videoFit === "cover";
    fitButton.setAttribute("aria-pressed", String(cover));
    fitButton.title = cover ? "Ekrana sığdır" : "Ekranı doldur";
    fitButton.setAttribute("aria-label", fitButton.title);
    pipButton.setAttribute("aria-pressed", String(Boolean(snapshot?.pip)));
    pipButton.title = snapshot?.pip ? "Küçük pencereden çık" : "Resim içinde resim";
    fullscreenButton.setAttribute("aria-pressed", String(Boolean(snapshot?.fullscreen)));
    fullscreenButton.title = snapshot?.fullscreen ? "Tam ekrandan çık" : "Tam ekran";
    const now = Date.now();
    if (
      api?.reportProgress
      && position >= 15
      && (now - lastProgressReportAt >= 10_000 || Math.abs(position - lastProgressReportPosition) >= 30)
    ) {
      lastProgressReportAt = now;
      lastProgressReportPosition = position;
      void api.reportProgress({
        tmdbId: requestedTmdbId,
        mediaType: requestedMediaType,
        title: requestedTitle,
        originalTitle: requestedOriginalTitle,
        year: requestedYear,
        posterUrl: requestedPosterUrl,
        seasonNumber: requestedSeasonNumber,
        episodeNumber: requestedEpisodeNumber,
        position,
        duration: duration || requestedRuntimeSeconds
      });
    }
  };

  const pollStatus = async () => {
    if (polling || trackSelectionPending || !api?.getStatus) return;
    polling = true;
    const requestedVolumeRevision = volumeRevision;
    const requestedSubtitleDelayRevision = subtitleDelayRevision;
    const requestedSubtitleDelayGeneration = subtitleDelayGeneration;
    const requestedVideoColorRevision = videoColorRevision;
    try {
      const snapshot = await api.getStatus();
      if (requestedSubtitleDelayGeneration !== subtitleDelayGeneration) return;
      if (snapshot?.active) updateInterface(snapshot, {
        allowVolume: requestedVolumeRevision === volumeRevision,
        allowSubtitleDelay: requestedSubtitleDelayRevision === subtitleDelayRevision,
        allowVideoColor: requestedVideoColorRevision === videoColorRevision
      });
      else {
        updateIntroButton(snapshot, 0);
        if (requestedSubtitleDelayRevision === subtitleDelayRevision) updateSubtitleDelaySnapshot(snapshot);
        updateVideoColorSnapshot(snapshot, { allowVideoColor: requestedVideoColorRevision === videoColorRevision });
      }
    } catch {
      // The native pipe can take a moment to become available.
      updateIntroButton(null, 0);
    } finally {
      polling = false;
    }
  };

  const issueCommand = async (action, value, message = "") => {
    revealControls();
    const isSeek = ["seek-intro", "seek-relative", "seek-absolute"].includes(action);
    if (isSeek) {
      introSeekPending = true;
      if (action !== "seek-intro") introSkipTarget = null;
      skipIntroButton.hidden = true;
    }
    try {
      await api.command(action, value);
      if (message) showToast(message);
      await pollStatus();
      return true;
    } catch {
      showToast("İşlem uygulanamadı. Tekrar deneyin.");
      return false;
    } finally {
      if (isSeek) {
        introSeekPending = false;
        updateIntroButton(introSnapshot, Number(introSnapshot?.position) || 0);
      }
    }
  };

  // Keep a private desired value for rapid steps, but show only the MPV/persist
  // acknowledgement. Old polls and old sessions cannot undo that result.
  const flushSubtitleDelay = () => {
    if (subtitleDelayWritePromise) return subtitleDelayWritePromise;
    const generation = subtitleDelayGeneration;
    const sessionKey = subtitleDelaySessionKey;
    const sessionId = String(latestSnapshot?.sessionId || "");
    const syncKey = latestSnapshot?.subtitleSyncKey;
    subtitleDelayWriteSessionKey = `${generation}|${sessionKey}`;
    subtitleDelayWritePromise = (async () => {
      while (pendingSubtitleDelay !== null && generation === subtitleDelayGeneration && sessionKey === subtitleDelaySessionKey) {
        if (!canAdjustSubtitleDelay()) break;
        const value = pendingSubtitleDelay;
        pendingSubtitleDelay = null;
        const result = await api.command("set-subtitle-delay", { seconds: value, syncKey });
        if (generation !== subtitleDelayGeneration || sessionKey !== subtitleDelaySessionKey) return;
        const acknowledgedDelay = getKnownSubtitleDelay(result?.snapshot);
        if (result?.ok !== true || result.persisted !== true || String(result.sessionId || "") !== sessionId
          || getSubtitleDelaySessionKey(result.snapshot) !== sessionKey || acknowledgedDelay === null
          || Math.abs(acknowledgedDelay - value) > 1e-6) {
          throw new Error("Altyazı senkronu doğrulanamadı.");
        }
        subtitleDelayAcknowledged = acknowledgedDelay;
        updateInterface({ ...latestSnapshot, ...result.snapshot }, { allowSubtitleDelay: false });
      }
    })().catch(() => {
      if (generation === subtitleDelayGeneration && sessionKey === subtitleDelaySessionKey) {
        showToast("İşlem uygulanamadı. Tekrar deneyin.");
      }
    }).finally(() => {
      subtitleDelayRevision += 1;
      subtitleDelayWritePromise = null;
      subtitleDelayWriteSessionKey = "";
      if (generation === subtitleDelayGeneration && sessionKey === subtitleDelaySessionKey) {
        pendingSubtitleDelay = null;
        subtitleDelayTarget = null;
      }
      updateSubtitleDelayControls();
      void pollStatus();
      revealControls({ persistent: Boolean(openTrackMenuType) });
    });
    updateSubtitleDelayControls();
    return subtitleDelayWritePromise;
  };

  const queueSubtitleDelay = (step, { reset = false } = {}) => {
    if (!canAdjustSubtitleDelay()) return;
    const previous = subtitleDelayTarget ?? subtitleDelayAcknowledged;
    const next = reset ? 0 : Math.max(-120, Math.min(120, Math.round((previous + step) * 1000) / 1000));
    if (next === previous) return;
    subtitleDelayRevision += 1;
    subtitleDelayTarget = next;
    pendingSubtitleDelay = next;
    revealControls({ persistent: true });
    void flushSubtitleDelay();
    updateSubtitleDelayControls();
  };

  const handleSubtitleSyncKeydown = (button, event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      event.preventDefault();
      event.stopPropagation();
      moveTrackOptionFocus(button, 1);
    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      event.preventDefault();
      event.stopPropagation();
      moveTrackOptionFocus(button, -1);
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      event.stopPropagation();
      moveTrackOptionFocus(button, event.key === "Home" ? "first" : "last");
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) button.click();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeTrackMenus({ restoreFocus: true });
      revealControls();
    }
  };
  [subtitleEarlierButton, subtitleLaterButton, subtitleResetButton].forEach((button) => {
    button.addEventListener("keydown", (event) => handleSubtitleSyncKeydown(button, event));
  });
  subtitleEarlierButton.addEventListener("click", () => queueSubtitleDelay(-0.5));
  subtitleLaterButton.addEventListener("click", () => queueSubtitleDelay(0.5));
  subtitleResetButton.addEventListener("click", () => queueSubtitleDelay(0, { reset: true }));

  // Serialize a whole color profile; a newer drag/reset replaces queued work.
  const flushVideoColor = () => {
    clearTimeout(videoColorTimer);
    videoColorTimer = 0;
    if (videoColorWritePromise) return videoColorWritePromise;
    if (!pendingVideoColor || !canAdjustVideoColor()) return Promise.resolve();
    const generation = videoColorGeneration;
    const sessionKey = videoColorSessionKey;
    videoColorWriteGeneration = generation;
    videoColorWritePromise = (async () => {
      while (pendingVideoColor && generation === videoColorGeneration && sessionKey === videoColorSessionKey) {
        const value = pendingVideoColor;
        pendingVideoColor = null;
        try {
          const result = await api.command("set-video-color", value);
          if (generation !== videoColorGeneration || sessionKey !== videoColorSessionKey) return;
          const acknowledged = getKnownVideoColor(result?.videoColor);
          if (result?.ok !== true || !acknowledged || videoColorKeys.some((key) => acknowledged[key] !== value[key])) {
            throw new Error("Video color acknowledgement failed");
          }
          videoColorAcknowledged = acknowledged;
          videoColorStatus.textContent = "";
        } catch {
          if (generation !== videoColorGeneration || sessionKey !== videoColorSessionKey) return;
          videoColorEditing = false;
          videoColorStatus.textContent = "Görüntü ayarları uygulanamadı. Tekrar deneyin.";
        }
        // A newer explicit drag/reset still runs after an earlier failure.
        if (!pendingVideoColor) videoColorTarget = null;
        updateVideoColorControls();
      }
    })().finally(() => {
      // A poll that began before this acknowledgement must not undo it.
      videoColorRevision += 1;
      videoColorWritePromise = null;
      updateVideoColorControls();
      void pollStatus();
    });
    updateVideoColorControls();
    return videoColorWritePromise;
  };

  const queueVideoColor = (values, { immediate = false } = {}) => {
    if (!canAdjustVideoColor()) return;
    videoColorRevision += 1;
    videoColorTarget = Object.fromEntries(videoColorKeys.map((key) => [key, Math.max(-100, Math.min(100, Number(values[key]) || 0))]));
    pendingVideoColor = { ...videoColorTarget };
    videoColorStatus.textContent = "";
    updateVideoColorControls();
    clearTimeout(videoColorTimer);
    if (immediate) void flushVideoColor();
    else videoColorTimer = window.setTimeout(flushVideoColor, 80);
    revealControls({ persistent: true });
  };

  const finishVideoColor = () => {
    videoColorEditing = false;
    void flushVideoColor();
  };

  videoColorKeys.forEach((key) => {
    const slider = videoColorSliders[key];
    slider.addEventListener("pointerdown", () => {
      videoColorEditing = true;
      revealControls({ persistent: true });
    });
    slider.addEventListener("input", () => queueVideoColor({
      ...(videoColorTarget || videoColorAcknowledged || neutralVideoColor()), [key]: Math.round(Number(slider.value) || 0)
    }));
    slider.addEventListener("change", finishVideoColor);
    slider.addEventListener("blur", finishVideoColor);
  });
  window.addEventListener("pointerup", () => { if (videoColorEditing) finishVideoColor(); });
  window.addEventListener("pointercancel", () => { if (videoColorEditing) finishVideoColor(); });
  videoColorResetButton.addEventListener("click", () => queueVideoColor(neutralVideoColor(), { immediate: true }));
  videoColorButton.addEventListener("click", () => {
    if (videoColorButton.disabled) return;
    const wasOpen = openTrackMenuType === "video-color";
    closeTrackMenus({ restoreFocus: wasOpen });
    if (!wasOpen) {
      openTrackMenuType = "video-color";
      skipIntroButton.hidden = true;
      videoColorMenu.hidden = false;
      timelineHover.classList.remove("is-visible");
      timelineHover.setAttribute("aria-hidden", "true");
      videoColorButton.setAttribute("aria-expanded", "true");
      positionTrackMenu();
      videoColorSliders.saturation.focus({ preventScroll: true });
    }
    revealControls({ persistent: !wasOpen });
  });
  videoColorMenu.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      closeTrackMenus({ restoreFocus: true });
      revealControls();
    }
  });

  // One volume write at a time; a drag replaces the queued value instead of
  // creating an IPC connection for every pointer event. Polling cannot undo it.
  const flushVolume = () => {
    clearTimeout(volumeTimer);
    volumeTimer = 0;
    if (volumeWritePromise) return volumeWritePromise;
    volumeWritePromise = (async () => {
      while (pendingVolume !== null) {
        const value = pendingVolume;
        pendingVolume = null;
        try { await api.command("set-volume", value); }
        catch { showToast("Ses seviyesi uygulanamadı."); }
      }
    })().finally(() => {
      // A poll started during an IPC write may still contain the old volume.
      // Invalidate that response even when the drag/write has just finished.
      volumeRevision += 1;
      volumeWritePromise = null;
      if (!volumeEditing) void pollStatus();
      revealControls();
    });
    return volumeWritePromise;
  };
  volumeSlider.addEventListener("pointerdown", () => {
    closeTrackMenus();
    volumeEditing = true;
    revealControls({ persistent: true });
  });
  volumeSlider.addEventListener("input", () => {
    volumeRevision += 1;
    pendingVolume = Math.max(0, Math.min(200, Number(volumeSlider.value) || 0));
    volumeSlider.style.setProperty("--volume-position", `${pendingVolume / 2}%`);
    volumeSlider.setAttribute("aria-valuetext", `%${Math.round(pendingVolume)}`);
    if (pendingVolume > 0) muteButton.classList.remove("is-muted");
    clearTimeout(volumeTimer);
    volumeTimer = window.setTimeout(flushVolume, 70);
    revealControls({ persistent: true });
  });
  const finishVolume = () => {
    volumeEditing = false;
    void flushVolume();
  };
  volumeSlider.addEventListener("change", finishVolume);
  volumeSlider.addEventListener("blur", finishVolume);
  window.addEventListener("pointerup", () => { if (volumeEditing) finishVolume(); });
  window.addEventListener("pointercancel", () => { if (volumeEditing) finishVolume(); });
  muteButton.addEventListener("click", async () => {
    if (mutePending) return;
    mutePending = true;
    muteButton.disabled = true;
    try { await flushVolume(); volumeRevision += 1; await issueCommand("toggle-mute"); }
    finally { volumeRevision += 1; mutePending = false; muteButton.disabled = false; void pollStatus(); }
  });
  sourceButton.addEventListener("click", () => {
    const wasOpen = openTrackMenuType === "source";
    closeTrackMenus();
    if (!wasOpen) {
      openTrackMenuType = "source";
      skipIntroButton.hidden = true;
      sourceMenu.hidden = false;
      sourceButton.setAttribute("aria-expanded", "true");
      positionTrackMenu();
      sourceMenu.querySelector("button:not([hidden])")?.focus({ preventScroll: true });
    }
    revealControls({ persistent: !wasOpen });
  });
  fitButton.addEventListener("click", () => {
    void issueCommand("set-video-fit", latestSnapshot?.videoFit === "cover" ? "contain" : "cover");
  });
  const changeWindowMode = async (action) => {
    if (windowModePending) return;
    windowModePending = true;
    pipButton.disabled = fullscreenButton.disabled = true;
    try { await issueCommand(action); }
    finally { windowModePending = false; pipButton.disabled = fullscreenButton.disabled = false; }
  };
  pipButton.addEventListener("click", () => void changeWindowMode("toggle-pip"));

  const cancelPendingRelativeSeek = () => {
    clearTimeout(relativeSeekTimer);
    relativeSeekTimer = 0;
    pendingRelativeSeekSeconds = 0;
    pendingRelativeSeekBase = null;
  };

  const formatSeekAmount = (seconds) => {
    const absoluteSeconds = Math.abs(Math.round(Number(seconds) || 0));
    const minutes = Math.floor(absoluteSeconds / 60);
    const remainder = absoluteSeconds % 60;
    if (minutes < 1) return `${absoluteSeconds} saniye`;
    return `${minutes} dk${remainder ? ` ${remainder} sn` : ""}`;
  };

  const queueRelativeSeek = (seconds) => {
    const delta = Number(seconds) || 0;
    if (!delta) return;
    if (pendingRelativeSeekBase === null) {
      pendingRelativeSeekBase = Math.max(0, Number(latestSnapshot?.position) || Number(timeline.value) || 0);
    }
    pendingRelativeSeekSeconds = Math.max(-600, Math.min(600, pendingRelativeSeekSeconds + delta));
    introSkipTarget = null;
    skipIntroButton.hidden = true;
    const duration = Math.max(0, Number(latestSnapshot?.duration) || Number(timeline.max) || 0);
    const targetPosition = Math.max(0, Math.min(duration || Number.MAX_SAFE_INTEGER, (
      pendingRelativeSeekBase + pendingRelativeSeekSeconds
    )));
    timeline.value = String(targetPosition);
    updateTimelineVisual(targetPosition, duration);
    currentTimeNode.textContent = formatTime(targetPosition);
    remainingTimeNode.textContent = `-${formatTime(Math.max(0, duration - targetPosition))}`;
    showToast(`${formatSeekAmount(pendingRelativeSeekSeconds)} ${pendingRelativeSeekSeconds > 0 ? "ileri" : "geri"}`);
    revealControls();

    clearTimeout(relativeSeekTimer);
    relativeSeekTimer = window.setTimeout(() => {
      const mergedSeconds = pendingRelativeSeekSeconds;
      relativeSeekTimer = 0;
      pendingRelativeSeekSeconds = 0;
      pendingRelativeSeekBase = null;
      if (Math.abs(mergedSeconds) < 0.5) return;
      void issueCommand("seek-relative", mergedSeconds);
    }, 400);
  };

  document.getElementById("close-button").addEventListener("click", () => {
    void issueCommand("quit");
  });
  document.getElementById("rewind-button").addEventListener("click", () => {
    queueRelativeSeek(-10);
  });
  document.getElementById("forward-button").addEventListener("click", () => {
    queueRelativeSeek(10);
  });
  const skipVerifiedIntro = async () => {
    updateIntroButton(introSnapshot, Number(introSnapshot?.position) || 0);
    if (skipIntroButton.hidden || !introWindow) return;
    const target = { end: introWindow.skipTo, sourceKey: introWindow.sourceKey };
    introSkipTarget = target;
    cancelPendingRelativeSeek();
    skipIntroButton.hidden = true;
    const ok = await issueCommand("seek-intro", target.end, "Intro atlandı");
    if (!ok && introSkipTarget === target) introSkipTarget = null;
    updateIntroButton(introSnapshot, Number(introSnapshot?.position) || 0);
  };
  skipIntroButton.addEventListener("click", () => void skipVerifiedIntro());
  playButton.addEventListener("click", () => void issueCommand("toggle-pause"));
  centerPlay.addEventListener("click", () => void issueCommand("toggle-pause"));
  audioButton.addEventListener("click", () => toggleTrackMenu("audio"));
  subtitleButton.addEventListener("click", () => toggleTrackMenu("sub"));
  subtitleImportButton?.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      event.preventDefault();
      event.stopPropagation();
      moveTrackOptionFocus(subtitleImportButton, 1);
    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      event.preventDefault();
      event.stopPropagation();
      moveTrackOptionFocus(subtitleImportButton, -1);
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      event.stopPropagation();
      moveTrackOptionFocus(subtitleImportButton, event.key === "Home" ? "first" : "last");
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      subtitleImportButton.click();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeTrackMenus({ restoreFocus: true });
    }
  });
  subtitleImportButton?.addEventListener("click", async () => {
    if (!api?.importSubtitle || subtitleImportButton.disabled) return;
    const importSessionKey = getSubtitleMediaSessionKey(latestSnapshot);
    const importGeneration = subtitleMediaGeneration;
    subtitleImportPending = true;
    subtitleImportButton.disabled = true;
    updateSubtitleDelayControls();
    subtitleImportButton.classList.add("is-loading");
    subtitleImportStatus.textContent = "Dosya seçici açılıyor…";
    revealControls({ persistent: true });
    try {
      const result = await api.importSubtitle();
      if (result?.cancelled) {
        subtitleImportStatus.textContent = "";
        return;
      }
      if (!result?.ok) throw new Error(result?.error || "Altyazı eklenemedi.");
      if (importGeneration !== subtitleMediaGeneration || getSubtitleMediaSessionKey(latestSnapshot) !== importSessionKey) {
        throw new Error("Altyazı durumu doğrulanamadı. Tekrar deneyin.");
      }
      if (result.snapshot?.active) {
        const snapshot = { ...latestSnapshot, ...result.snapshot };
        if (String(result.snapshot.mediaPath || "") !== String(latestSnapshot?.mediaPath || "")
          || getSubtitleMediaSessionKey(snapshot) !== importSessionKey) {
          throw new Error("Altyazı durumu doğrulanamadı. Tekrar deneyin.");
        }
        updateInterface(snapshot);
      } else {
        await pollStatus();
        if (importGeneration !== subtitleMediaGeneration || getSubtitleMediaSessionKey(latestSnapshot) !== importSessionKey) {
          throw new Error("Altyazı durumu doğrulanamadı. Tekrar deneyin.");
        }
      }
      renderTrackMenu("sub");
      positionTrackMenu();
      subtitleImportStatus.textContent = `${result.fileName || "Altyazı"} eklendi ve kaydedildi.`;
      showToast("Dış altyazı eklendi");
      window.requestAnimationFrame(() => {
        subtitleMenu.querySelector(".track-option.is-selected")?.focus({ preventScroll: true });
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Altyazı eklenemedi.";
      subtitleImportStatus.textContent = message;
      showToast(message);
    } finally {
      subtitleImportButton.disabled = false;
      subtitleImportPending = false;
      updateSubtitleDelayControls();
      subtitleImportButton.classList.remove("is-loading");
      revealControls({ persistent: Boolean(openTrackMenuType) });
    }
  });
  document.getElementById("speed-button").addEventListener("click", () => {
    void issueCommand("cycle-speed", undefined, "Oynatma hızı değiştirildi");
  });
  document.getElementById("settings-button").addEventListener("click", () => {
    showToast(`${audioLabel.textContent} • ${subtitleLabel.textContent}`);
  });
  document.getElementById("fullscreen-button").addEventListener("click", () => {
    void changeWindowMode("toggle-fullscreen");
  });
  document.getElementById("info-button").addEventListener("click", () => {
    showToast("İçerik bilgisi");
  });
  document.getElementById("episodes-button").addEventListener("click", () => {
    showToast("Bölümler oynatmadan çıkınca kullanılabilir");
  });
  document.getElementById("cast-button").addEventListener("click", () => {
    showToast("Oyuncular ve ekip oynatmadan çıkınca kullanılabilir");
  });

  timeline.addEventListener("pointerdown", () => {
    closeTrackMenus();
    seeking = true;
    introSkipTarget = null;
    skipIntroButton.hidden = true;
    revealControls({ persistent: true });
  });
  timeline.addEventListener("input", () => {
    const duration = Math.max(0, Number(timeline.max) || 0);
    const position = Math.max(0, Number(timeline.value) || 0);
    updateTimelineVisual(position, duration);
    currentTimeNode.textContent = formatTime(position);
    remainingTimeNode.textContent = `-${formatTime(Math.max(0, duration - position))}`;
  });
  timeline.addEventListener("change", () => {
    const position = Math.max(0, Number(timeline.value) || 0);
    seeking = false;
    cancelPendingRelativeSeek();
    void issueCommand("seek-absolute", position);
  });
  const finishPointerSeek = () => {
    if (!seeking) return;
    seeking = false;
    revealControls();
    void pollStatus();
  };
  window.addEventListener("pointerup", finishPointerSeek);
  window.addEventListener("pointercancel", finishPointerSeek);
  window.addEventListener("blur", finishPointerSeek);
  timeline.addEventListener("keydown", (event) => {
    const duration = Number(timeline.max) || 0;
    const current = Number(timeline.value) || 0;
    const targets = { ArrowLeft: current - 10, ArrowRight: current + 10, Home: 0, End: duration };
    if (!(event.key in targets)) return;
    event.preventDefault();
    event.stopPropagation();
    timeline.value = String(Math.max(0, Math.min(duration, targets[event.key])));
    timeline.dispatchEvent(new Event("input"));
    timeline.dispatchEvent(new Event("change"));
  });
  const configureSpriteLayer = (layer, sheet, column, row) => {
    const columns = Math.max(1, Number(storyboardManifest?.columns) || 1);
    const rows = Math.max(1, Number(storyboardManifest?.rows) || 1);
    layer.src = sheet.url;
    layer.style.width = `${columns * 100}%`;
    layer.style.height = `${rows * 100}%`;
    layer.style.transform = `translate3d(-${(column / columns) * 100}%, -${(row / rows) * 100}%, 0)`;
  };

  const renderStoryboardFrame = (seconds) => {
    if (!storyboardReady || !storyboardManifest) return false;
    const interval = Math.max(1, Number(storyboardManifest.interval) || 1);
    const frameCount = Math.max(1, Number(storyboardManifest.frameCount) || 1);
    const framesPerSheet = Math.max(1, Number(storyboardManifest.framesPerSheet) || 1);
    const columns = Math.max(1, Number(storyboardManifest.columns) || 1);
    const frameIndex = Math.min(frameCount - 1, Math.floor(Math.max(0, Number(seconds) || 0) / interval));
    if (frameIndex === activePreviewFrameIndex) return true;

    const sheetIndex = Math.floor(frameIndex / framesPerSheet);
    const localIndex = frameIndex % framesPerSheet;
    const column = localIndex % columns;
    const row = Math.floor(localIndex / columns);
    const sheet = storyboardManifest.sheets[sheetIndex];
    if (!sheet?.url || !sheet.image?.complete || sheet.image.naturalWidth < 1) return false;

    if (sheetIndex === activePreviewSheetIndex) {
      configureSpriteLayer(timelinePreviewSprites[activeSpriteLayer], sheet, column, row);
    } else {
      const nextLayerIndex = 1 - activeSpriteLayer;
      const nextLayer = timelinePreviewSprites[nextLayerIndex];
      const previousLayer = timelinePreviewSprites[activeSpriteLayer];
      configureSpriteLayer(nextLayer, sheet, column, row);
      nextLayer.classList.add("is-active");
      previousLayer.classList.remove("is-active");
      activeSpriteLayer = nextLayerIndex;
      activePreviewSheetIndex = sheetIndex;
    }
    activePreviewFrameIndex = frameIndex;
    storyboardRenderCount += 1;
    timelinePreviewFallback.classList.remove("is-visible");
    timeline.dataset.previewFrame = String(frameIndex);
    timeline.dataset.previewBucket = String(frameIndex * interval);
    return true;
  };

  const animatePreviewPosition = () => {
    previewPositionFrame = 0;
    if (previewPositionCurrent === null) previewPositionCurrent = previewPositionTarget;
    const distance = previewPositionTarget - previewPositionCurrent;
    previewPositionCurrent += distance * 0.24;
    if (Math.abs(distance) < 0.2) previewPositionCurrent = previewPositionTarget;
    timelineHover.style.setProperty("--preview-x", `${previewPositionCurrent.toFixed(2)}px`);
    if (previewPositionCurrent !== previewPositionTarget) {
      previewPositionFrame = requestAnimationFrame(animatePreviewPosition);
    }
  };

  const setPreviewPosition = (value, immediate = false) => {
    previewPositionTarget = value;
    if (immediate || previewPositionCurrent === null) {
      previewPositionCurrent = value;
      timelineHover.style.setProperty("--preview-x", `${value.toFixed(2)}px`);
    }
    if (!previewPositionFrame) previewPositionFrame = requestAnimationFrame(animatePreviewPosition);
  };

  const requestFallbackPreview = (seconds) => {
    // An uncached frame requires FFmpeg to open another random REMUX read.
    // Doing that under the pointer competes with the seek the user is about
    // to make. Only already-built sprite sheets are rendered during playback.
    void seconds;
  };

  const updateTimelineHover = (event) => {
    if (openTrackMenuType) return;
    const rect = timeline.getBoundingClientRect();
    if (rect.width <= 0) return;
    const localX = Math.max(0, Math.min(rect.width, event.clientX - rect.left));
    const thumbWidth = shell.classList.contains("reference-player") ? 16 : 9;
    const ratio = Math.max(0, Math.min(1, (localX - thumbWidth / 2) / Math.max(1, rect.width - thumbWidth)));
    const duration = Math.max(0, Number(latestSnapshot?.duration) || Number(timeline.max) || 0);
    const previewSeconds = duration * ratio;
    const rendered = renderStoryboardFrame(previewSeconds);
    if (!rendered) {
      timelinePreviewFallback.classList.toggle("is-visible", previewFallbackReady);
      requestFallbackPreview(previewSeconds);
    }
    const hasPreview = rendered || previewFallbackReady;
    timelineHover.classList.toggle("is-time-only", !hasPreview);
    const bubbleHalfWidth = Math.min(rect.width / 2, Math.max(42, timelineHover.offsetWidth / 2 + 5));
    const safeBubbleX = Math.max(bubbleHalfWidth, Math.min(rect.width - bubbleHalfWidth, localX));
    setPreviewPosition(safeBubbleX, !timelineHover.classList.contains("is-visible"));
    timelineHover.style.setProperty("--stem-x", `${Math.max(8, Math.min(timelineHover.offsetWidth - 8, timelineHover.offsetWidth / 2 + localX - safeBubbleX))}px`);
    timelineHoverTime.textContent = formatTime(previewSeconds);
    timelineHover.classList.add("is-visible");
    timelineHover.setAttribute("aria-hidden", "false");
  };
  timeline.addEventListener("pointerenter", (event) => {
    timelinePointerInside = true;
    lastTimelinePointerX = event.clientX;
    updateTimelineHover(event);
    revealControls({ persistent: true });
  });
  timeline.addEventListener("pointermove", (event) => {
    lastTimelinePointerX = event.clientX;
    updateTimelineHover(event);
  });
  timeline.addEventListener("pointerleave", () => {
    timelinePointerInside = false;
    timelineHover.classList.remove("is-visible");
    timelineHover.setAttribute("aria-hidden", "true");
    revealControls();
  });

  shell.addEventListener("mousemove", () => revealControls());
  shell.addEventListener("focusin", () => revealControls());
  shell.addEventListener("focusout", () => window.setTimeout(() => {
    if (openTrackMenuType && !document.activeElement?.closest(".track-menu-anchor")) closeTrackMenus();
    revealControls();
  }, 0));
  window.addEventListener("resize", () => {
    refreshSubtitleLift();
    updateTimelineVisual(Number(timeline.value), Number(timeline.max));
    positionTrackMenu();
    if (timelinePointerInside) updateTimelineHover({ clientX: lastTimelinePointerX });
  });
  if (controls && typeof ResizeObserver === "function") {
    new ResizeObserver(refreshSubtitleLift).observe(controls);
  }
  shell.addEventListener("click", (event) => {
    if (openTrackMenuType && !event.target.closest(".track-menu-anchor")) {
      closeTrackMenus();
      revealControls();
    }
    if (event.target.closest("button, input, .player-controls")) return;
    if (shell.classList.contains("controls-visible")) hideControls();
    else revealControls();
  });
  shell.addEventListener("dblclick", (event) => {
    if (event.target.closest("button, input, .player-controls")) return;
    void issueCommand("toggle-pause");
  });

  window.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (event.repeat && !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    const interactiveTarget = event.target instanceof Element
      ? event.target.closest("button, input, textarea, select, [contenteditable], [role='textbox'], [role='menu'], [role='dialog']")
      : null;
    if (interactiveTarget) {
      if (event.key === "Escape" && openTrackMenuType) {
        event.preventDefault();
        closeTrackMenus({ restoreFocus: true });
        revealControls();
      }
      return;
    }
    if (openTrackMenuType && event.key !== "Escape") return;
    if (event.key === "Escape") {
      event.preventDefault();
      if (openTrackMenuType) {
        closeTrackMenus({ restoreFocus: true });
        revealControls();
      } else {
        void issueCommand("quit");
      }
    } else if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      void issueCommand("toggle-pause");
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      queueRelativeSeek(-10);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      queueRelativeSeek(10);
    } else if (event.key === "F11" || event.key.toLowerCase() === "f") {
      event.preventDefault();
      void changeWindowMode("toggle-fullscreen");
    } else if (event.key.toLowerCase() === "a") {
      event.preventDefault();
      void issueCommand("cycle-audio", undefined, "Ses parçası değiştirildi");
    } else if (event.key.toLowerCase() === "s") {
      if (introSeekPending || seeking || pendingRelativeSeekSeconds || subtitleImportPending) return;
      event.preventDefault();
      updateIntroButton(introSnapshot, Number(introSnapshot?.position) || 0);
      if (!skipIntroButton.hidden) void skipVerifiedIntro();
      else void issueCommand("cycle-subtitle", undefined, "Altyazı değiştirildi");
    }
  });

  window.__saliPreviewDebug = () => ({
    mode: "storyboard-sprite",
    requested: storyboardRequested,
    ready: storyboardReady,
    frameCount: Number(storyboardManifest?.frameCount) || 0,
    sheetCount: storyboardManifest?.sheets?.length || 0,
    interval: Number(storyboardManifest?.interval) || 0,
    activeFrame: activePreviewFrameIndex,
    activeBucket: activePreviewFrameIndex >= 0
      ? activePreviewFrameIndex * (Number(storyboardManifest?.interval) || 0)
      : -1,
    renderCount: storyboardRenderCount,
    requestCount: storyboardRequestCount,
    hoverNetworkRequests: previewFrameNetworkRequests
  });

  window.addEventListener("beforeunload", () => {
    if (latestSnapshot?.active && api?.reportProgress) {
      void api.reportProgress({
        tmdbId: requestedTmdbId,
        mediaType: requestedMediaType,
        title: requestedTitle,
        originalTitle: requestedOriginalTitle,
        year: requestedYear,
        posterUrl: requestedPosterUrl,
        seasonNumber: requestedSeasonNumber,
        episodeNumber: requestedEpisodeNumber,
        position: Number(latestSnapshot.position) || 0,
        duration: Number(latestSnapshot.duration) || requestedRuntimeSeconds
      });
    }
    clearTimeout(storyboardPollTimer);
    clearTimeout(previewFrameRequestTimer);
    clearTimeout(relativeSeekTimer);
    clearTimeout(volumeTimer);
    clearTimeout(videoColorTimer);
    pendingVideoColor = null;
    videoColorGeneration += 1;
    pendingVolume = null;
    if (previewPositionFrame) cancelAnimationFrame(previewPositionFrame);
    storyboardLoadGeneration += 1;
  });

  revealControls();
  void pollStatus();
  window.setInterval(pollStatus, 500);
})();
