// Lecteur vidéo et audio des formations : grand bouton de lecture, barre de
// progression, recul et avance de 10 s, vitesse, volume, plein écran.
// Clavier (lecteur actif) : espace ou K, flèches gauche et droite, M, F.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cx } from '../../lib/cx';
import { clock } from '../../lib/trainings';
import { useFullscreen } from '../../lib/useFullscreen';
import { Spinner } from '../ui';
import { PlayerIcon, type PlayerIconName } from './PlayerIcon';

const SPEEDS = [1, 1.25, 1.5, 2, 0.75];
const HIDE_AFTER = 2600;

export function MediaPlayer({ kind, src, title, onSeen, onUnplayable, ended }: {
  kind: 'video' | 'audio';
  src: string;
  title: string;
  onSeen: () => void;            // 90 % de la durée atteints, ou fin
  onUnplayable: () => void;      // format refusé par le navigateur, réseau…
  ended?: ReactNode;             // proposé à la fin (contenu suivant)
}) {
  const { t, i18n } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const media = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [started, setStarted] = useState(false);
  const [finished, setFinished] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [active, setActive] = useState(true);   // commandes visibles
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const full = useFullscreen(box, media);
  const video = kind === 'video';

  // Pendant la lecture d'une vidéo, les commandes s'effacent sans mouvement
  const wake = () => {
    setActive(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setActive(false), HIDE_AFTER);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  const toggle = () => {
    const m = media.current;
    if (!m) return;
    wake();
    // Le grand bouton disparaît : le lecteur garde le focus, donc le clavier
    if (!started) box.current?.focus({ preventScroll: true });
    if (m.paused) m.play().catch(() => undefined);   // un échec réel passe par onError
    else m.pause();
  };
  const seek = (to: number) => {
    const m = media.current;
    if (!m || !m.duration) return;
    m.currentTime = Math.min(Math.max(0, to), m.duration);
    setTime(m.currentTime);
    wake();
  };
  const skip = (seconds: number) => seek((media.current?.currentTime ?? 0) + seconds);
  const mute = () => { if (media.current) media.current.muted = !media.current.muted; };
  const nextSpeed = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!;
    if (media.current) media.current.playbackRate = next;
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // Un bouton garde l'espace ; la barre de progression garde ses flèches
    const onButton = e.target instanceof HTMLButtonElement;
    const onRange = e.target instanceof HTMLInputElement;
    const key = e.key.toLowerCase();
    if (key === 'k' || (key === ' ' && !onButton)) toggle();
    else if (key === 'arrowleft' && !onRange) skip(-10);
    else if (key === 'arrowright' && !onRange) skip(10);
    else if (key === 'm') mute();
    else if (key === 'f' && video && full.supported) full.toggle();
    else return;
    e.preventDefault();
  };

  const events = {
    onPlay: () => { setPlaying(true); setStarted(true); setFinished(false); wake(); },
    onPause: () => { setPlaying(false); setWaiting(false); },
    onWaiting: () => setWaiting(true),
    onPlaying: () => setWaiting(false),
    onSeeked: () => setWaiting(false),
    onLoadedMetadata: () => setDuration(media.current?.duration ?? 0),
    onDurationChange: () => setDuration(media.current?.duration ?? 0),
    onVolumeChange: () => setMuted(media.current?.muted ?? false),
    onRateChange: () => setSpeed(media.current?.playbackRate ?? 1),
    onProgress: () => {
      const m = media.current;
      if (m && m.buffered.length) setBuffered(m.buffered.end(m.buffered.length - 1));
    },
    onTimeUpdate: () => {
      const m = media.current;
      if (!m) return;
      setTime(m.currentTime);
      if (m.duration && m.currentTime / m.duration >= 0.9) onSeen();
    },
    onSeeking: () => setFinished(false),
    onEnded: () => { setFinished(true); setActive(true); onSeen(); },
    onError: onUnplayable,
  };

  const known = Number.isFinite(duration) && duration > 0;
  const percent = (value: number) => (known ? Math.min(100, (value / duration) * 100) : 0);
  const label = finished ? t('trainings.player.replay') : playing ? t('trainings.player.pause') : t('trainings.player.play');
  const icon: PlayerIconName = finished ? 'replay' : playing ? 'pause' : 'play';
  const visible = !video || active || !playing;

  const controls = (
    <div className={cx('flex flex-col gap-1.5', video && 'player-bar px-3 pt-10 pb-2 sm:px-5 sm:pb-3', video && !visible && 'player-bar-off')}>
      <input
        type="range" min={0} max={known ? duration : 0} step="any" value={known ? time : 0} disabled={!known}
        onChange={(e) => seek(Number(e.target.value))}
        onKeyDown={(e) => {
          // Pas par défaut trop fin (step="any") : 5 s par flèche
          if (e.key === 'ArrowLeft') { e.preventDefault(); skip(-5); }
          if (e.key === 'ArrowRight') { e.preventDefault(); skip(5); }
        }}
        aria-label={t('trainings.player.position')}
        aria-valuetext={t('trainings.player.at', { time: clock(time), total: clock(duration) })}
        className="player-range"
        style={{ '--played': `${percent(time)}%`, '--buffered': `${percent(buffered)}%` } as React.CSSProperties}
      />
      <div className="flex items-center gap-0.5 sm:gap-1">
        <Control icon={icon} label={label} onClick={toggle} />
        <Control icon="back" label={t('trainings.player.rewind')} onClick={() => skip(-10)} />
        <Control icon="forward" label={t('trainings.player.forward')} onClick={() => skip(10)} />
        <span className="px-2 text-sm whitespace-nowrap tabular-nums">{clock(time)} <span className="opacity-70">/ {known ? clock(duration) : '–:––'}</span></span>
        <span className="flex-1" />
        <button type="button" onClick={nextSpeed} aria-label={t('trainings.player.speed', { speed: speed.toLocaleString(i18n.language) })}
          className="player-control min-w-12 px-2 text-sm font-semibold tabular-nums">
          {speed.toLocaleString(i18n.language)}×
        </button>
        {/* Téléphone : le volume se règle avec les touches de l'appareil */}
        <span className="hidden sm:contents">
          <Control icon={muted ? 'muted' : 'sound'} label={muted ? t('trainings.player.unmute') : t('trainings.player.mute')} onClick={mute} />
        </span>
        {video && full.supported && (
          <Control icon={full.active ? 'reduce' : 'expand'} label={full.active ? t('trainings.player.exitFullscreen') : t('trainings.player.fullscreen')} onClick={full.toggle} />
        )}
      </div>
    </div>
  );

  if (!video) {
    return (
      <div ref={box} role="group" aria-label={title} onKeyDown={onKey} className="night flex flex-col gap-6 p-5 sm:p-8">
        <audio ref={media} src={src} preload="metadata" {...events} />
        <div className="flex items-center gap-5">
          <button type="button" onClick={toggle} aria-label={label} className="player-big size-20 shrink-0">
            {waiting ? <Spinner /> : <PlayerIcon name={icon} className="size-9" />}
          </button>
          <div aria-hidden className={cx('sound-bars flex h-20 min-w-0 flex-1 items-center gap-[3px] overflow-hidden', playing && 'sound-bars-on')}>
            {BARS.map((h, i) => (
              <span key={i} style={{ height: `${h}%`, animationDelay: `${(i % 9) * -110}ms` }}
                className={cx('min-w-[3px] flex-1 rounded-full', known && (i / BARS.length) * 100 < percent(time) ? 'bg-window' : 'bg-white/30')} />
            ))}
          </div>
        </div>
        {controls}
        {finished && ended}
      </div>
    );
  }

  return (
    <div
      ref={box} role="group" tabIndex={-1} aria-label={title} onKeyDown={onKey} onPointerMove={wake} onFocus={wake}
      className={cx('player relative isolate flex aspect-video w-full items-center justify-center overflow-hidden bg-black text-white', !visible && 'cursor-none')}
    >
      {/* #t : affiche une image de la vidéo avant la lecture, même sur iPhone */}
      <video ref={media} src={`${src}#t=0.1`} preload="metadata" playsInline {...events} onClick={toggle} className="size-full object-contain" />
      {!started && (
        <button type="button" onClick={toggle} aria-label={t('trainings.player.playTitle', { title })}
          className="player-poster absolute inset-0 flex items-center justify-center">
          <span className="player-big size-20 sm:size-24"><PlayerIcon name="play" className="size-10 sm:size-12" /></span>
          {known && <span className="absolute right-4 bottom-4 rounded-md bg-black/70 px-2 py-0.5 text-sm font-semibold tabular-nums">{clock(duration)}</span>}
        </button>
      )}
      {waiting && playing && <span className="pointer-events-none absolute"><Spinner /></span>}
      {finished && ended && <div className="absolute inset-0 flex items-center justify-center bg-black/65 p-4 pb-20">{ended}</div>}
      {started && <div className="absolute inset-x-0 bottom-0">{controls}</div>}
    </div>
  );
}

// Silhouette d'une onde sonore (décorative : ne représente pas le fichier)
const BARS = Array.from({ length: 56 }, (_, i) => 22 + Math.round(70 * Math.abs(Math.sin(i * 0.55) * Math.cos(i * 0.21))));

function Control({ icon, label, onClick }: { icon: PlayerIconName; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className="player-control size-11">
      <PlayerIcon name={icon} />
    </button>
  );
}
