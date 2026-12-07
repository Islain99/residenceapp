// Teinte du haut de l'accueil (décor du quart affiché) : l'en-tête, posé
// dessus, s'y accorde tant qu'on n'a pas défilé.
import { createContext, useContext } from 'react';

export type Tone = 'light' | 'dark';
export const ToneContext = createContext<{ tone: Tone; setTone: (t: Tone) => void }>({ tone: 'light', setTone: () => {} });
export const useHeroTone = () => useContext(ToneContext).tone;
export const useSetHeroTone = () => useContext(ToneContext).setTone;
