import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { SavingsCurrency, SavingsGoalDto } from './savings.dto';

describe('SavingsGoalDto image', () => {
    const goal = {
        id: 'goal-1',
        name: 'Chair',
        targetAmount: 40000,
        currency: SavingsCurrency.UAH,
        monthlyContribution: 0,
        createdAt: '2026-12-10T00:00:00.000Z',
    };

    const errorsFor = (image: string) =>
        validate(plainToInstance(SavingsGoalDto, { ...goal, image }), {
            whitelist: true,
            forbidNonWhitelisted: true,
        });

    it('accepts a shop photo link', async () => {
        expect(await errorsFor('https://hotline.ua/img/tx/1.jpg')).toEqual([]);
    });

    it('accepts an uploaded photo', async () => {
        expect(await errorsFor('data:image/webp;base64,UklGRg==')).toEqual([]);
    });

    it('rejects other images and plain http links', async () => {
        expect(
            await errorsFor('data:image/svg+xml;base64,PHN2Zz4='),
        ).not.toEqual([]);
        expect(await errorsFor('http://shop.ua/1.jpg')).not.toEqual([]);
    });

    it('rejects an uploaded photo over the size limit', async () => {
        const huge = `data:image/jpeg;base64,${'A'.repeat(200_001)}`;
        expect(await errorsFor(huge)).not.toEqual([]);
    });
});
