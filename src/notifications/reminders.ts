import {
    FREE_FREEZE_INTERVAL,
    getDayDifference,
    isDayKey,
} from '../transactions/helpers/streak';

export type ReminderLocale = 'ru' | 'ua' | 'en';

export type NotificationSettings = {
    evening: boolean;
    streak: boolean;
    time: string;
    timeZone: string;
    locale: ReminderLocale;
    lastSentDay?: string;
};

export type Reminder = {
    kind: 'streak' | 'evening';
    title: string;
    body: string;
    url: string;
};

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
    evening: true,
    streak: true,
    time: '21:00',
    timeZone: 'Europe/Kyiv',
    locale: 'ru',
};

const LATE_WINDOW_MINUTES = 180;

const TEXTS: Record<
    ReminderLocale,
    {
        streakTitle: (days: number) => string;
        streakBody: string;
        streakFrozenBody: string;
        eveningTitle: string;
        eveningBody: string;
        testTitle: string;
        testBody: string;
    }
> = {
    ru: {
        streakTitle: (days) => `Серия ${days} дн. ждёт тебя`,
        streakBody:
            'Сегодня приложение ещё не открывалось. Загляни до полуночи, иначе серия начнётся заново.',
        streakFrozenBody:
            'Сегодня приложение ещё не открывалось. Загляни до полуночи, чтобы не тратить заморозку.',
        eveningTitle: 'Запиши сегодняшние траты',
        eveningBody:
            'За сегодня ещё нет ни одной операции. Пара минут, пока всё помнится.',
        testTitle: 'Уведомления работают',
        testBody: 'Так будет выглядеть вечернее напоминание.',
    },
    ua: {
        streakTitle: (days) => `Серія ${days} дн. чекає на тебе`,
        streakBody:
            'Сьогодні застосунок ще не відкривався. Зазирни до півночі, інакше серія почнеться заново.',
        streakFrozenBody:
            'Сьогодні застосунок ще не відкривався. Зазирни до півночі, щоб не витрачати заморозку.',
        eveningTitle: 'Запиши сьогоднішні витрати',
        eveningBody:
            'За сьогодні ще немає жодної операції. Кілька хвилин, поки все пам’ятається.',
        testTitle: 'Сповіщення працюють',
        testBody: 'Так виглядатиме вечірнє нагадування.',
    },
    en: {
        streakTitle: (days) => `Your ${days}-day streak is waiting`,
        streakBody:
            'You have not opened the app today. Drop in before midnight or the streak starts over.',
        streakFrozenBody:
            'You have not opened the app today. Drop in before midnight to keep your freeze.',
        eveningTitle: 'Log today’s spending',
        eveningBody:
            'Nothing is recorded for today yet. A couple of minutes while you still remember.',
        testTitle: 'Notifications work',
        testBody: 'This is how the evening reminder will look.',
    },
};

export const textsFor = (locale: string) =>
    TEXTS[
        (['ru', 'ua', 'en'] as const).find((item) => item === locale) ?? 'ru'
    ];

export const isTimeZone = (value: string) => {
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: value });
        return true;
    } catch {
        return false;
    }
};

export const localClock = (now: Date, timeZone: string) => {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: isTimeZone(timeZone) ? timeZone : 'UTC',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
    }).formatToParts(now);
    const get = (type: string) =>
        parts.find((part) => part.type === type)?.value ?? '00';
    return {
        day: `${get('year')}-${get('month')}-${get('day')}`,
        minutes: Number(get('hour')) * 60 + Number(get('minute')),
    };
};

const toMinutes = (time: string) => {
    const match = /^(\d{2}):(\d{2})$/.exec(time);
    return match ? Number(match[1]) * 60 + Number(match[2]) : 21 * 60;
};

export type ReminderInput = {
    now: Date;
    settings: NotificationSettings;
    transactions: { date: Date | string; transactionType: string }[];
    streak?: {
        lastVisit: string;
        current: number;
        freeFreezeAt?: string;
    } | null;
    freezes: number;
};

export const decideReminder = ({
    now,
    settings,
    transactions,
    streak,
    freezes,
}: ReminderInput): (Reminder & { day: string }) | null => {
    const { day, minutes } = localClock(now, settings.timeZone);
    const start = toMinutes(settings.time);

    if (settings.lastSentDay === day) return null;
    if (minutes < start || minutes >= start + LATE_WINDOW_MINUTES) return null;

    const texts = textsFor(settings.locale);
    const visitedToday = streak?.lastVisit === day;
    const streakAlive =
        !!streak &&
        isDayKey(streak.lastVisit) &&
        getDayDifference(streak.lastVisit, day) === 1 &&
        streak.current >= 2;

    if (settings.streak && streakAlive && !visitedToday && streak) {
        const freeReady =
            !streak.freeFreezeAt ||
            !isDayKey(streak.freeFreezeAt) ||
            getDayDifference(streak.freeFreezeAt, day) >= FREE_FREEZE_INTERVAL;
        return {
            kind: 'streak',
            title: texts.streakTitle(streak.current),
            body:
                freezes > 0 || freeReady
                    ? texts.streakFrozenBody
                    : texts.streakBody,
            url: '/',
            day,
        };
    }

    const loggedToday = transactions.some(
        (item) =>
            item.transactionType !== 'transfer' &&
            localClock(new Date(item.date), settings.timeZone).day === day,
    );

    if (settings.evening && !loggedToday) {
        return {
            kind: 'evening',
            title: texts.eveningTitle,
            body: texts.eveningBody,
            url: '/operations',
            day,
        };
    }

    return null;
};
