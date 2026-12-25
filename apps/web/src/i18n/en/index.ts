// Anglais : mêmes parties que le français (i18n/fr/index.ts)
import type fr from '../fr';
import type { Translation } from '../types';
import absences from './absences';
import stats from './stats';
import account from './account';
import admin from './admin';
import agenda from './agenda';
import auth from './auth';
import common from './common';
import exports from './exports';
import health from './health';
import help from './help';
import journal from './journal';
import messages from './messages';
import platform from './platform';
import residents from './residents';
import schedule from './schedule';
import shell from './shell';
import support from './support';
import trainings from './trainings';

export default { common, auth, shell, journal, residents, agenda, schedule, messages, admin, account, platform, help, health, absences, stats, support, trainings, exports } satisfies Translation<typeof fr>;
