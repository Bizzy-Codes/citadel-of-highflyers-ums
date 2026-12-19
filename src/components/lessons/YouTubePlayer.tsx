import { useEffect, useRef } from 'react';

// Plays a YouTube video inside the portal (privacy-friendly player, no
// "related videos" at the end) and reports how much of it was watched, so
// the questions can open once a child has really seen the lesson.

interface YTPlayer {
  destroy: () => void;
  getCurrentTime: () => number;
  getDuration: () => number;
}
interface YTApi {
  Player: new (el: HTMLElement, opts: {
    videoId: string;
    host?: string;
    playerVars?: Record<string, number | string>;
    events?: { onStateChange?: (e: { data: number }) => void };
  }) => YTPlayer;
}
declare global {
  interface Window { YT?: YTApi; onYouTubeIframeAPIReady?: () => void }
}

let apiPromise: Promise<YTApi> | null = null;
function loadYouTubeApi(): Promise<YTApi> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise<YTApi>((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      if (window.YT) resolve(window.YT); else reject(new Error('YouTube unavailable'));
    };
    const tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    tag.onerror = () => { apiPromise = null; reject(new Error('YouTube unavailable')); };
    document.head.appendChild(tag);
  });
  return apiPromise;
}

interface Props {
  videoId: string;
  /** called with the furthest point reached, 0 to 1, while the video plays */
  onProgress?: (fraction: number) => void;
  onEnded?: () => void;
  onFailed?: () => void;
}

const YouTubePlayer = ({ videoId, onProgress, onEnded, onFailed }: Props) => {
  const host = useRef<HTMLDivElement>(null);
  // keep the latest callbacks without restarting the player
  const cb = useRef({ onProgress, onEnded, onFailed });
  useEffect(() => { cb.current = { onProgress, onEnded, onFailed }; });

  useEffect(() => {
    let player: YTPlayer | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let cancelled = false;
    let furthest = 0;
    const mount = document.createElement('div');
    host.current?.appendChild(mount);

    loadYouTubeApi().then((YT) => {
      if (cancelled) return;
      player = new YT.Player(mount, {
        videoId,
        host: 'https://www.youtube-nocookie.com',
        playerVars: { rel: 0, modestbranding: 1, playsinline: 1, iv_load_policy: 3, fs: 1 },
        events: {
          onStateChange: (e) => {
            if (e.data === 0) { cb.current.onProgress?.(1); cb.current.onEnded?.(); }
          },
        },
      });
      timer = setInterval(() => {
        try {
          const d = player?.getDuration() ?? 0;
          if (d > 0) {
            furthest = Math.max(furthest, (player?.getCurrentTime() ?? 0) / d);
            cb.current.onProgress?.(Math.min(furthest, 1));
          }
        } catch { /* player not ready yet */ }
      }, 1000);
    }).catch(() => { if (!cancelled) cb.current.onFailed?.(); });

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      try { player?.destroy(); } catch { /* already gone */ }
      mount.remove();
    };
  }, [videoId]);

  return <div className="ls-video" ref={host} />;
};

export default YouTubePlayer;
