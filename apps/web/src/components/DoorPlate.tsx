// Numéro de chambre, comme la plaque à côté de la porte : le repère du
// personnel pour retrouver un résident dans une liste.
import { cx } from '../lib/cx';

export function DoorPlate({ room, large, small }: { room: string | null; large?: boolean; small?: boolean }) {
  return (
    <span aria-hidden={!room} className={cx(
      'flex shrink-0 items-center justify-center overflow-hidden rounded-lg px-1 font-bold',
      large ? 'h-20 min-w-20 text-3xl' : small ? 'h-9 w-12 text-sm' : 'h-14 w-16 text-xl',
      room ? 'bg-side-hover text-white' : 'bg-sunken text-muted',
    )}>
      {room ?? '–'}
    </span>
  );
}
