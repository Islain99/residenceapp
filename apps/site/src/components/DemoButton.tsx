// « Demander une démonstration » partout sur le site : le camion Havria
// emporte la demande, puis la page de démonstration s'ouvre. Déjà sur cette
// page, on descend simplement jusqu'au formulaire.
import { useLocation, useNavigate } from 'react-router';
import DepotOrderButton from '@/components/ui/depot-order-button';
import { useLang, useMessages } from '../i18n';
import { pageOfPath, pathOf } from '../lib/pages';

export function DemoButton({ size = 'lg', tone = 'light', label, onLeave, className }: {
  size?: 'lg' | 'md' | 'sm';
  tone?: 'light' | 'dark';
  label?: string;
  /** Appelé juste avant de quitter (ex. fermer le menu mobile) */
  onLeave?: () => void;
  className?: string;
}) {
  const m = useMessages().common;
  const lang = useLang();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const onContact = pageOfPath(pathname) === 'contact';
  return (
    <DepotOrderButton
      label={label ?? m.cta.demo}
      doneLabel={m.depot.done}
      doneMessage={m.depot.doneMessage}
      busyLabel={m.depot.busy}
      mark="HAVRIA"
      size={size}
      tone={tone}
      className={className}
      onDone={() => window.setTimeout(() => {
        onLeave?.();
        if (onContact) document.getElementById('formulaire')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        else void navigate(pathOf('contact', lang), { viewTransition: true });
      }, 650)}
    />
  );
}
