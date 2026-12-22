// Champ des pages publiques : icône à gauche et, pour un mot de passe, un œil
// pour l'afficher. Le libellé reste écrit au-dessus (il ne disparaît pas en écrivant).
import { useId, useState, type InputHTMLAttributes, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { cx } from '../lib/cx';
import { NavIcon, type NavIconName } from './NavIcon';
import { control } from './ui';

export function IconField({ label, icon, type, inputRef, ...props }: InputHTMLAttributes<HTMLInputElement> & {
  label: string; icon: NavIconName; inputRef?: Ref<HTMLInputElement>;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [shown, setShown] = useState(false);
  const secret = type === 'password';
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      <div className="relative">
        <NavIcon name={icon} className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted" />
        <input id={id} ref={inputRef} type={secret && shown ? 'text' : type} {...props}
          className={cx(control, 'h-13 pl-11', secret && 'pr-12', secret && !shown && 'portal-secret')} />
        {secret && (
          <button type="button" aria-pressed={shown} aria-label={t('auth.login.showPassword')} title={t('auth.login.showPassword')}
            onClick={() => setShown(!shown)}
            className={cx('absolute top-1/2 right-1 flex size-11 -translate-y-1/2 items-center justify-center rounded-lg hover:text-ink', shown ? 'text-primary' : 'text-muted')}>
            <NavIcon name="oeil" className="size-5" />
          </button>
        )}
      </div>
    </div>
  );
}
