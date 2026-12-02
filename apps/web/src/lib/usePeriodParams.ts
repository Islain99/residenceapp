// Période d'une page de statistiques dans l'adresse : ?periode=annee&date=AAAA-MM-JJ
// (mois en cours par défaut), donc partageable.
import { useSearchParams } from 'react-router';
import type { StatsPeriod } from '../api/types';
import { fromDateParam } from './format';

export function usePeriodParams() {
  const [params, setParams] = useSearchParams();
  const unit: StatsPeriod = params.get('periode') === 'annee' ? 'year' : 'month';
  const date = fromDateParam(params.get('date')) ? params.get('date')! : undefined;
  // null : retire le paramètre (période par défaut : mois en cours)
  const go = (next: { periode?: string | null; date?: string | null }) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) { if (v) p.set(k, v); else p.delete(k); }
    setParams(p, { replace: true });
  };
  return { unit, date, go };
}

