// Bornes d'une période de statistiques (mois ou année) dans le fuseau de la
// résidence : dates locales (affichage, séries) et instants (requêtes).
// La période précédente sert aux comparaisons.
import { sql } from 'kysely';
import type { Db } from './note-view.js';

export type PeriodUnit = 'month' | 'year';

export interface Period {
  unit: PeriodUnit;
  start_date: string;     // premier jour (AAAA-MM-JJ)
  end_date: string;       // premier jour de la période suivante (exclu)
  prev_date: string;      // premier jour de la période précédente
  cur_from: Date;
  cur_to: Date;
  prev_from: Date;
  today: string;          // aujourd'hui, date locale
}

export async function periodBounds(db: Db, tz: string, unit: PeriodUnit, date?: string | null): Promise<Period> {
  const step = unit === 'month' ? '1 month' : '1 year';
  const { rows: [b] } = await sql<Omit<Period, 'unit'>>`
    WITH base AS (
      SELECT date_trunc(${unit}, coalesce(${date ?? null}::date, (now() AT TIME ZONE ${tz})::date)::timestamp) AS s
    )
    SELECT to_char(s, 'YYYY-MM-DD') AS start_date,
           to_char(s + ${step}::interval, 'YYYY-MM-DD') AS end_date,
           to_char(s - ${step}::interval, 'YYYY-MM-DD') AS prev_date,
           s AT TIME ZONE ${tz} AS cur_from,
           (s + ${step}::interval) AT TIME ZONE ${tz} AS cur_to,
           (s - ${step}::interval) AT TIME ZONE ${tz} AS prev_from,
           to_char(now() AT TIME ZONE ${tz}, 'YYYY-MM-DD') AS today
    FROM base`.execute(db);
  return { unit, ...b! };
}

// Période renvoyée au client
export const periodBody = (p: Period) => ({ unit: p.unit, start: p.start_date, end: p.end_date, previousStart: p.prev_date });
