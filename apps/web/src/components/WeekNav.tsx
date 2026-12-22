// Période précédente / suivante, retour à aujourd'hui, et la période affichée
import { NavIcon } from './NavIcon';
import { Button } from './ui';

export function WeekNav({ previous, next, now, title, onPrevious, onNext, onNow }: {
  previous: string; next: string; now: string; title: string; onPrevious: () => void; onNext: () => void; onNow: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="flex gap-1">
        <Button aria-label={previous} title={previous} className="w-11 px-0" onClick={onPrevious}><NavIcon name="gauche" className="size-5" /></Button>
        <Button aria-label={next} title={next} className="w-11 px-0" onClick={onNext}><NavIcon name="droite" className="size-5" /></Button>
      </div>
      <h2 className="text-xl font-bold first-letter:uppercase">{title}</h2>
      <Button variant="ghost" className="px-3" onClick={onNow}>{now}</Button>
    </div>
  );
}
