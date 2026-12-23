// Plein écran d'un élément. Sur iPhone, seule la vidéo elle-même peut passer
// en plein écran (webkitEnterFullscreen), avec les commandes du système.
import { useEffect, useState, type RefObject } from 'react';

type AppleVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void; webkitSupportsFullscreen?: boolean };

export function useFullscreen(box: RefObject<HTMLElement | null>, video?: RefObject<HTMLMediaElement | null>) {
  const [active, setActive] = useState(false);
  useEffect(() => {
    const update = () => setActive(document.fullscreenElement !== null && document.fullscreenElement === box.current);
    document.addEventListener('fullscreenchange', update);
    return () => document.removeEventListener('fullscreenchange', update);
  }, [box]);

  const supported = document.fullscreenEnabled || (video !== undefined && 'webkitEnterFullscreen' in HTMLVideoElement.prototype);
  const toggle = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (document.fullscreenEnabled) box.current?.requestFullscreen().catch(() => undefined);
    else (video?.current as AppleVideo | null | undefined)?.webkitEnterFullscreen?.();
  };
  return { active, supported, toggle };
}
