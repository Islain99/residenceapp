// Moment de la journée, selon l'heure de l'appareil (page de connexion)
export type DayPeriod = 'morning' | 'day' | 'evening' | 'night';

export function dayPeriod(date = new Date()): DayPeriod {
  const h = date.getHours();
  return h >= 5 && h < 10 ? 'morning' : h >= 10 && h < 16 ? 'day' : h >= 16 && h < 21 ? 'evening' : 'night';
}
