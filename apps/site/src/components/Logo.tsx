// Logo Havria : la maison (fichier de l'application, fond transparent) et le
// nom. Sur fond sombre, la version au marine éclairci (logo-dark.png).
import { asset } from '../lib/asset';
import { cx } from '../lib/cx';

export function Logo({ tone = 'light', className }: { tone?: 'light' | 'dark'; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-2.5', className)}>
      <img src={asset(tone === 'dark' ? 'logo-dark.png' : 'logo.png')} alt="" width={40} height={40}
        className="size-10 shrink-0 object-contain" />
      <span className={cx('font-display text-[1.6rem] font-bold leading-none tracking-[-0.02em] [font-stretch:90%]',
        tone === 'dark' ? 'text-white' : 'text-navy')}>
        Havria
      </span>
    </span>
  );
}

// Grande maison (sections d'appel à l'action)
export function Mark({ tone = 'light', className }: { tone?: 'light' | 'dark'; className?: string }) {
  return (
    <img src={asset(tone === 'dark' ? 'havria-mark-light.webp' : 'havria-mark.webp')} alt="" width={640} height={640}
      loading="lazy" decoding="async" className={cx('object-contain', className)} />
  );
}
