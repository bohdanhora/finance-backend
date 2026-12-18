import 'reflect-metadata';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose, { Model } from 'mongoose';
import { AuthenticatedRequest } from 'src/app.controller';
import { User, UserSchema } from 'src/auth/schemas/user.schema';
import { UserWriteQueue } from 'src/guards/user-write-lock';
import { CalculationService } from './helpers/calculation.service';
import { getDayDifference, toDayKey } from './helpers/streak';
import { PetService } from './pet.service';
import {
    AllTransactionsInfo,
    AllTransactionsInfoSchema,
} from './schemas/all-info.schema';
import { TransactionsService } from './transactions.service';

jest.setTimeout(120000);

const userId = '507f1f77bcf86cd799439011';
const request = { userId } as AuthenticatedRequest;

const shiftDay = (days: number) =>
    toDayKey(new Date(Date.now() + days * 24 * 60 * 60 * 1000));

describe('concurrent writes against a real database', () => {
    let server: MongoMemoryServer;
    let model: Model<AllTransactionsInfo>;
    let transactions: TransactionsService;
    let pets: PetService;

    beforeAll(async () => {
        server = await MongoMemoryServer.create();
        await mongoose.connect(server.getUri());
        model = mongoose.model(
            AllTransactionsInfo.name,
            AllTransactionsInfoSchema,
        ) as unknown as Model<AllTransactionsInfo>;
        const users = mongoose.model(
            User.name,
            UserSchema,
        ) as unknown as Model<User>;
        transactions = new TransactionsService(
            users,
            model,
            new CalculationService(),
        );
        pets = new PetService(model);
    });

    afterAll(async () => {
        await mongoose.disconnect();
        await server.stop();
    });

    const seed = async (extra: Record<string, unknown>) => {
        await model.deleteMany({});
        await model.collection.insertOne({
            userId,
            totalAmount: 0,
            totalIncome: 0,
            totalSpend: 0,
            nextMonthTotalAmount: 0,
            savePercent: 0,
            lastProcessedMonth: toDayKey().slice(0, 7),
            transactions: [],
            expectedIncomes: [],
            ...extra,
        });
    };

    const read = async () =>
        (await model.collection.findOne({ userId })) as unknown as {
            streak: { current: number; lastVisit: string };
            pet: { coins: number; freezes: number };
            expectedIncomes: { id: string }[];
        };

    it('spends a bought freeze once while the pet syncs at the same time', async () => {
        const today = toDayKey();
        const lastVisit = shiftDay(-3);

        for (let round = 0; round < 10; round += 1) {
            await seed({
                streak: {
                    lastVisit,
                    current: 40,
                    best: 40,
                    history: [lastVisit],
                    celebrated: [10],
                    freeFreezeAt: shiftDay(-2),
                },
                pet: {
                    species: 'bulldog',
                    coins: 100,
                    earned: 100,
                    owned: [],
                    equipped: {},
                    freezes: 2,
                    claimed: ['welcome'],
                },
            });

            await Promise.all([
                transactions.recordStreakVisit({ day: today }, request),
                pets.sync({ day: today, offset: 0 }, request),
            ]);

            const stored = await read();
            expect(getDayDifference(lastVisit, today)).toBe(3);
            expect(stored.streak.current).toBe(41);
            expect(stored.streak.lastVisit).toBe(today);
            expect(stored.pet.freezes).toBe(0);
            expect(stored.pet.coins).toBeGreaterThanOrEqual(100);
        }
    });

    it('keeps the streak when two visits race for the last freeze', async () => {
        const today = toDayKey();
        const lastVisit = shiftDay(-2);
        await seed({
            streak: {
                lastVisit,
                current: 9,
                best: 9,
                history: [lastVisit],
                celebrated: [],
                freeFreezeAt: shiftDay(-1),
            },
            pet: { coins: 0, freezes: 1, owned: [], claimed: [] },
        });

        const [first, second] = await Promise.all([
            transactions.recordStreakVisit({ day: today }, request),
            transactions.recordStreakVisit({ day: today }, request),
        ]);

        const stored = await read();
        expect(stored.pet.freezes).toBe(0);
        expect(stored.streak.current).toBe(10);
        expect(first.streak.current).toBe(10);
        expect(second.streak.current).toBe(10);
    });

    it('keeps every expected income added in parallel through the write queue', async () => {
        await seed({});
        const queue = new UserWriteQueue();

        await Promise.all(
            Array.from({ length: 8 }, (_, index) =>
                queue.run(userId, () =>
                    transactions.addExpectedIncome(
                        {
                            item: {
                                id: `income-${index}`,
                                title: `Income ${index}`,
                                amount: 100 + index,
                                day: 5,
                                recurring: false,
                            },
                        },
                        request,
                    ),
                ),
            ),
        );

        const stored = await read();
        expect(stored.expectedIncomes.map((item) => item.id).sort()).toEqual(
            Array.from({ length: 8 }, (_, index) => `income-${index}`).sort(),
        );
    });
});
