import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { isNotFutureDate } from './not-future-date';
import { TransactionDto, TransactionType } from './transaction.dto';

describe('isNotFutureDate', () => {
    const now = Date.parse('2026-12-18T10:00:00.000Z');

    it('accepts past days and the rest of today in any timezone', () => {
        expect(isNotFutureDate('2026-12-17T09:51:00.000Z', now)).toBe(true);
        expect(isNotFutureDate('2026-12-18T23:59:00.000Z', now)).toBe(true);
        expect(isNotFutureDate('2026-12-19T12:00:00.000Z', now)).toBe(true);
        expect(isNotFutureDate(undefined, now)).toBe(true);
    });

    it('rejects a date days ahead', () => {
        expect(isNotFutureDate('2026-12-21T09:51:00.000Z', now)).toBe(false);
        expect(isNotFutureDate('2027-01-01T00:00:00.000Z', now)).toBe(false);
    });
});

describe('TransactionDto date', () => {
    it('rejects an operation dated next week', async () => {
        const future = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
        const dto = plainToInstance(TransactionDto, {
            transactionType: TransactionType.EXPENSE,
            id: 'expense-1',
            value: 10,
            date: future.toISOString(),
            categorie: 'products',
            description: 'beer',
        });

        const errors = await validate(dto);

        expect(errors.map((error) => error.property)).toEqual(['date']);
    });
});
