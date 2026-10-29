import { TextStyle } from 'react-native';

export const colors = {
  paper: '#FAF9F5', surface: '#FFFEFA', tonal: '#F0EEE6',
  ink: '#292925', muted: '#68675F', line: '#DEDDD4', control: '#969388',
  accent: '#994C36', accentSoft: '#F0E1D9', positive: '#52624D', warning: '#8B5439',
  danger: '#A43C32', dangerSoft: '#FAEDE9', scrim: 'rgba(41,41,37,0.32)',
};
export const fonts = { body: 'InstrumentSans', serif: 'HezhuSerif', serifMedium: 'HezhuSerifMedium' };
export const serif = (size: number): TextStyle => ({ fontFamily: fonts.serif, fontSize: size, lineHeight: Math.round(size * 1.5), color: colors.ink, fontWeight: '400' });
