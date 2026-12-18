import 'reflect-metadata';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose, { Model } from 'mongoose';
import { AuthenticatedRequest } from 'src/app.controller';
import { User, UserSchema } from 'src/auth/schemas/user.schema';
import { SavingsCurrency, SavingsStorage } from './dtos/savings.dto';
import { TransactionDto, TransactionType } from './dtos/transaction.dto';
import { CalculationService } from './helpers/calculation.service';
import { toDayKey } from './helpers/streak';
import {
    AllTransactionsInfo,
    AllTransactionsInfoSchema,
} from './schemas/all-info.schema';
import { TransactionsService } from './transactions.service';

jest.setTimeout(120000);

const userId = '507f1f77bcf86cd799439012';
const request = { userId } as AuthenticatedRequest;

describe('deleting and restoring an operation', () => {
    let server: MongoMemoryServer;
    let model: Model<AllTransactionsInfo>;
    let service: TransactionsService;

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
        service = new TransactionsService(
            users,
            model,
            new CalculationService(),
        );
    });

    afterAll(async () => {
        await mongoose.disconnect();
        await server.stop();
    });

    beforeEach(async () => {
        await model.deleteMany({});
        await model.collection.insertOne({
            userId,
            totalAmount: 1000,
            totalIncome: 1000,
            totalSpend: 0,
            nextMonthTotalAmount: 0,
            savePercent: 0,
            lastProcessedMonth: toDayKey().slice(0, 7),
            cards: [
                {
                    id: 'main',
                    name: 'Main',
                    skin: 'default',
                    balance: 1000,
                    createdAt: '2026-01-01T00:00:00.000Z',
                },
            ],
            transactions: [],
            savingsOperations: [],
        });
    });

    const expense = (patch: Partial<TransactionDto> = {}): TransactionDto =>
        ({
            id: 'beer',
            transactionType: TransactionType.EXPENSE,
            value: 100,
            date: new Date('2026-12-18T09:51:00.000Z'),
            categorie: 'products',
            description: 'beer',
            cardId: 'main',
            ...patch,
        }) as TransactionDto;

    const read = async () =>
        (await model.collection.findOne({ userId })) as unknown as {
            cards: { balance: number }[];
            totalSpend: number;
            transactions: { id: string; date: Date }[];
            savingsOperations: { id: string }[];
            deletedTransactions: unknown[];
        };

    it('puts the same operation and balance back', async () => {
        await service.newTransaction(expense(), request);
        await service.deleteTransaction({ transactionId: 'beer' }, request);

        let stored = await read();
        expect(stored.cards[0].balance).toBe(1000);
        expect(stored.transactions).toHaveLength(0);
        expect(stored.deletedTransactions).toHaveLength(1);

        const result = await service.restoreTransaction(
            { transactionId: 'beer' },
            request,
        );

        stored = await read();
        expect(result.message).toBe('Operation restored');
        expect(stored.cards[0].balance).toBe(900);
        expect(stored.totalSpend).toBe(100);
        expect(stored.transactions.map((item) => item.id)).toEqual(['beer']);
        expect(new Date(stored.transactions[0].date).toISOString()).toBe(
            '2026-12-18T09:51:00.000Z',
        );
        expect(stored.deletedTransactions).toHaveLength(0);

        await expect(
            service.restoreTransaction({ transactionId: 'beer' }, request),
        ).rejects.toThrow('can no longer be restored');
    });

    it('brings back the linked savings deposit with the same id', async () => {
        await service.newTransaction(
            expense({
                id: 'save',
                categorie: 'savings',
                savingsStorage: SavingsStorage.CASH,
                savingsCurrency: SavingsCurrency.UAH,
            }),
            request,
        );
        const depositId = (await read()).savingsOperations[0].id;

        await service.deleteTransaction({ transactionId: 'save' }, request);
        expect((await read()).savingsOperations).toHaveLength(0);

        await service.restoreTransaction({ transactionId: 'save' }, request);
        const stored = await read();
        expect(stored.savingsOperations.map((item) => item.id)).toEqual([
            depositId,
        ]);
        expect(stored.cards[0].balance).toBe(900);
    });

    it('ignores a repeated add of the same operation', async () => {
        await service.newTransaction(expense(), request);
        const repeated = await service.newTransaction(expense(), request);

        const stored = await read();
        expect(repeated.message).toBe('Transaction already added');
        expect(stored.transactions).toHaveLength(1);
        expect(stored.cards[0].balance).toBe(900);
    });
});
