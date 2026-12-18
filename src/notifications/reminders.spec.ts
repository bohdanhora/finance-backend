import {
    DEFAULT_NOTIFICATION_SETTINGS,
    decideReminder,
    localClock,
} from './reminders';

const settings = { ...DEFAULT_NOTIFICATION_SETTINGS, timeZone: 'Europe/Kyiv' };
const at = (iso: string) => new Date(iso);

describe('decideReminder', () => {
    it('reads the clock in the user timezone', () => {
        expect(
            localClock(at('2026-12-18T19:05:00.000Z'), 'Europe/Kyiv'),
        ).toEqual({
            day: '2026-12-18',
            minutes: 21 * 60 + 5,
        });
        expect(
            localClock(at('2026-12-18T23:30:00.000Z'), 'Europe/Kyiv').day,
        ).toBe('2026-12-19');
    });

    it('stays quiet before the chosen time and long after it', () => {
        const input = {
            settings,
            transactions: [],
            streak: null,
            freezes: 0,
        };
        expect(
            decideReminder({ ...input, now: at('2026-12-18T18:50:00.000Z') }),
        ).toBeNull();
        expect(
            decideReminder({ ...input, now: at('2026-12-18T22:10:00.000Z') }),
        ).toBeNull();
        expect(
            decideReminder({ ...input, now: at('2026-12-18T19:00:00.000Z') })
                ?.kind,
        ).toBe('evening');
    });

    it('warns about the streak first when the app was not opened today', () => {
        const reminder = decideReminder({
            now: at('2026-12-18T19:10:00.000Z'),
            settings,
            transactions: [],
            streak: {
                lastVisit: '2026-12-17',
                current: 106,
                freeFreezeAt: '2026-12-15',
            },
            freezes: 0,
        });

        expect(reminder?.kind).toBe('streak');
        expect(reminder?.title).toContain('106');
        expect(reminder?.body).toContain('серия начнётся заново');
        expect(reminder?.day).toBe('2026-12-18');
    });

    it('mentions the freeze when one would save the streak', () => {
        const reminder = decideReminder({
            now: at('2026-12-18T19:10:00.000Z'),
            settings,
            transactions: [],
            streak: { lastVisit: '2026-12-17', current: 20 },
            freezes: 0,
        });
        expect(reminder?.body).toContain('заморозку');
    });

    it('asks to log spending only when today has no records, once a day', () => {
        const visited = { lastVisit: '2026-12-18', current: 10 };
        const now = at('2026-12-18T19:10:00.000Z');

        expect(
            decideReminder({
                now,
                settings,
                streak: visited,
                freezes: 0,
                transactions: [
                    {
                        date: '2026-12-18T07:51:00.000Z',
                        transactionType: 'expense',
                    },
                ],
            }),
        ).toBeNull();

        expect(
            decideReminder({
                now,
                settings,
                streak: visited,
                freezes: 0,
                transactions: [
                    {
                        date: '2026-12-18T07:51:00.000Z',
                        transactionType: 'transfer',
                    },
                ],
            })?.kind,
        ).toBe('evening');

        expect(
            decideReminder({
                now,
                settings: { ...settings, lastSentDay: '2026-12-18' },
                streak: visited,
                freezes: 0,
                transactions: [],
            }),
        ).toBeNull();
    });

    it('respects switched off reminders and the chosen language', () => {
        const now = at('2026-12-18T19:10:00.000Z');
        const streak = { lastVisit: '2026-12-17', current: 30 };

        expect(
            decideReminder({
                now,
                settings: { ...settings, streak: false, evening: false },
                streak,
                freezes: 0,
                transactions: [],
            }),
        ).toBeNull();
        expect(
            decideReminder({
                now,
                settings: { ...settings, locale: 'en', streak: false },
                streak,
                freezes: 0,
                transactions: [],
            })?.title,
        ).toBe('Log today’s spending');
    });
});
