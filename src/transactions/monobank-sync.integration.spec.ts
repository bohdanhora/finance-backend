import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose, { Model } from 'mongoose';
import { AuthenticatedRequest } from 'src/app.controller';
import { CalculationService } from './helpers/calculation.service';
import { deriveEncryptionKey, encryptSecret } from './helpers/secret-cipher';
import { toDayKey } from './helpers/streak';
import { MonobankSyncService } from './monobank-sync.service';
import { TransactionsService } from './transactions.service';
import { CardsService } from './cards.service';
import {
    AllTransactionsInfo,
    AllTransactionsInfoSchema,
} from './schemas/all-info.schema';

jest.setTimeout(120000);

const userId = '507f1f77bcf86cd799439013';
const request = { userId } as AuthenticatedRequest;
const SECRET = 'connections-test-secret';

describe('Monobank card sync', () => {
    let server: MongoMemoryServer;
    let model: Model<AllTransactionsInfo>;
    let service: MonobankSyncService;
    let fetchSpy: jest.SpyInstance;

    beforeAll(async () => {
        server = await MongoMemoryServer.create();
        await mongoose.connect(server.getUri());
        model = mongoose.model(
            AllTransactionsInfo.name,
            AllTransactionsInfoSchema,
        );
        const values: Record<string, string> = {
            'connections.secret': SECRET,
            'app.backendUrl': 'https://api.example.com/',
        };
        service = new MonobankSyncService(model, new CalculationService(), {
            get: (key: string) => values[key],
        } as unknown as ConfigService);
    });

    afterAll(async () => {
        await mongoose.disconnect();
        await server.stop();
    });

    beforeEach(async () => {
        fetchSpy = jest
            .spyOn(global, 'fetch')
            .mockResolvedValue(new Response(null, { status: 200 }));
        await model.deleteMany({});
        await model.collection.insertOne({
            userId,
            currency: 'uah',
            totalAmount: 1500,
            totalIncome: 0,
            totalSpend: 0,
            nextMonthTotalAmount: 0,
            savePercent: 0,
            lastProcessedMonth: toDayKey().slice(0, 7),
            cards: [
                {
                    id: 'mono',
                    name: 'Mono',
                    skin: 'default',
                    balance: 1000,
                    createdAt: '2026-01-01T00:00:00.000Z',
                },
                {
                    id: 'cash',
                    name: 'Cash',
                    skin: 'default',
                    balance: 500,
                    createdAt: '2026-01-01T00:00:00.000Z',
                },
            ],
            transactions: [],
            monobankToken: encryptSecret(
                'mono-token',
                deriveEncryptionKey(SECRET),
            ),
        });
    });

    afterEach(() => fetchSpy.mockRestore());

    const read = async () =>
        (await model.collection.findOne({ userId })) as unknown as {
            cards: { id: string; balance: number }[];
            totalAmount: number;
            totalSpend: number;
            totalIncome: number;
            transactions: {
                id: string;
                transactionType: string;
                value: number;
                categorie: string;
                description: string;
                cardId: string;
                source?: string;
            }[];
            monobankWebhook?: { secret: string; url: string };
        };

    const link = () =>
        service.setLinks(
            {
                links: [
                    {
                        accountId: 'black-uah',
                        cardId: 'mono',
                        currencyCode: 980,
                        balance: 1_234_56,
                        creditLimit: 0,
                    },
                ],
            },
            request,
        );

    const event = (
        id: string,
        amount: number,
        balance: number,
        mcc = 5411,
    ) => ({
        type: 'StatementItem',
        data: {
            account: 'black-uah',
            statementItem: {
                id,
                time: Math.floor(Date.parse('2026-12-18T09:51:00.000Z') / 1000),
                description: 'Сільпо',
                mcc,
                amount,
                balance,
            },
        },
    });

    it('registers the webhook and aligns the card with the bank balance', async () => {
        const result = await link();
        const stored = await read();

        expect(fetchSpy).toHaveBeenCalledTimes(1);
        const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
        expect(url).toBe('https://api.monobank.ua/personal/webhook');
        expect((init.headers as Record<string, string>)['X-Token']).toBe(
            'mono-token',
        );
        expect(
            (JSON.parse(init.body as string) as { webHookUrl: string })
                .webHookUrl,
        ).toBe(stored.monobankWebhook?.url);
        expect(stored.monobankWebhook?.url).toMatch(
            /^https:\/\/api\.example\.com\/monobank\/webhook\/[a-f0-9]{48}$/,
        );
        expect(stored.cards.find((card) => card.id === 'mono')?.balance).toBe(
            1234.56,
        );
        expect(stored.totalAmount).toBe(1734.56);
        expect(result.active).toBe(true);
    });

    it('imports a purchase once and follows the bank balance', async () => {
        await link();
        const secret = (await read()).monobankWebhook!.secret;

        await service.handleWebhook(secret, event('op1', -45_50, 1_189_06));
        await service.handleWebhook(secret, event('op1', -45_50, 1_189_06));

        const stored = await read();
        expect(stored.transactions).toHaveLength(1);
        expect(stored.transactions[0]).toMatchObject({
            id: 'mono-op1',
            transactionType: 'expense',
            value: 45.5,
            categorie: 'groceries',
            description: 'Сільпо',
            cardId: 'mono',
            source: 'monobank',
        });
        expect(stored.cards.find((card) => card.id === 'mono')?.balance).toBe(
            1189.06,
        );
        expect(stored.totalSpend).toBe(45.5);
        expect(stored.totalAmount).toBe(1689.06);
    });

    it('records an incoming payment as income', async () => {
        await link();
        const secret = (await read()).monobankWebhook!.secret;

        await service.handleWebhook(
            secret,
            event('op2', 2000_00, 3234_56, 4829),
        );

        const stored = await read();
        expect(stored.transactions[0]).toMatchObject({
            transactionType: 'income',
            value: 2000,
            categorie: 'income',
        });
        expect(stored.totalIncome).toBe(2000);
    });

    it('ignores unknown secrets, unlinked accounts and other events', async () => {
        await link();
        const secret = (await read()).monobankWebhook!.secret;

        await service.handleWebhook('f'.repeat(48), event('x1', -100, 0));
        await service.handleWebhook(secret, {
            ...event('x2', -100, 0),
            data: { ...event('x2', -100, 0).data, account: 'other' },
        });
        await service.handleWebhook(secret, { type: 'Ping' });

        expect((await read()).transactions).toHaveLength(0);
    });

    it('refuses an account in another currency and unregisters when unlinked', async () => {
        await expect(
            service.setLinks(
                {
                    links: [
                        {
                            accountId: 'usd',
                            cardId: 'mono',
                            currencyCode: 840,
                            balance: 0,
                            creditLimit: 0,
                        },
                    ],
                },
                request,
            ),
        ).rejects.toThrow('main currency');

        await link();
        fetchSpy.mockClear();
        await service.setLinks({ links: [] }, request);

        const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
        expect(
            (JSON.parse(init.body as string) as { webHookUrl: string })
                .webHookUrl,
        ).toBe('');
        expect((await read()).monobankWebhook).toBeUndefined();
    });

    it('links a purchase that was already written down by hand instead of adding it again', async () => {
        await link();
        const secret = (await read()).monobankWebhook!.secret;
        await model.collection.updateOne(
            { userId },
            {
                $set: {
                    transactions: [
                        {
                            id: 'manual',
                            transactionType: 'expense',
                            value: 45.5,
                            date: '2026-12-18T10:30:00.000Z',
                            categorie: 'groceries',
                            description: 'продукти',
                            cardId: 'mono',
                        },
                    ],
                },
            },
        );

        await service.handleWebhook(secret, event('op1', -45_50, 1_189_06));
        await service.handleWebhook(secret, event('op1', -45_50, 1_189_06));
        await service.handleWebhook(secret, event('op2', -45_50, 1_143_56));

        const stored = await read();
        expect(stored.transactions.map((item) => item.id)).toEqual([
            'manual',
            'mono-op2',
        ]);
        expect(
            (stored.transactions[0] as unknown as { bankId?: string }).bankId,
        ).toBe('op1');
        expect(stored.cards.find((card) => card.id === 'mono')?.balance).toBe(
            1143.56,
        );
    });

    it('does not turn a transfer between own cards into income', async () => {
        await link();
        const secret = (await read()).monobankWebhook!.secret;
        await model.collection.updateOne(
            { userId },
            {
                $set: {
                    transactions: [
                        {
                            id: 'move',
                            transactionType: 'transfer',
                            value: 300,
                            date: '2026-12-18T09:00:00.000Z',
                            categorie: 'transfers',
                            description: '',
                            cardId: 'cash',
                            toCardId: 'mono',
                        },
                    ],
                },
            },
        );

        await service.handleWebhook(
            secret,
            event('top', 300_00, 1_534_56, 4829),
        );

        const stored = await read();
        expect(stored.transactions).toHaveLength(1);
        expect(stored.totalIncome).toBe(0);
        expect(stored.cards.find((card) => card.id === 'mono')?.balance).toBe(
            1534.56,
        );
    });

    it('adds operations missed before linking without charging the card twice', async () => {
        await link();
        await model.collection.updateOne(
            { userId },
            {
                $set: {
                    transactions: [
                        {
                            id: 'manual',
                            transactionType: 'expense',
                            value: 20,
                            date: '2026-12-18T08:00:00.000Z',
                            categorie: 'restaurant',
                            description: 'кава',
                            cardId: 'mono',
                        },
                    ],
                },
            },
        );
        const at = (iso: string) => Math.floor(new Date(iso).getTime() / 1000);
        const items = [
            {
                id: 'a',
                time: at('2026-12-18T08:05:00Z'),
                description: "Кав'ярня",
                mcc: 5814,
                amount: -20_00,
                balance: 1_214_56,
            },
            {
                id: 'b',
                time: at('2026-12-18T10:00:00Z'),
                description: 'Сільпо',
                mcc: 5411,
                amount: -50_00,
                balance: 1_164_56,
            },
        ];

        const first = await service.importItems(
            { accountId: 'black-uah', items, balance: 1_164_56 },
            request,
        );
        const again = await service.importItems(
            { accountId: 'black-uah', items, balance: 1_164_56 },
            request,
        );

        expect(first).toEqual({ added: 1, linked: 1 });
        expect(again).toEqual({ added: 0, linked: 0 });
        const stored = await read();
        expect(stored.transactions.map((item) => item.id)).toEqual([
            'mono-b',
            'manual',
        ]);
        expect(stored.cards.find((card) => card.id === 'mono')?.balance).toBe(
            1164.56,
        );
        await expect(
            service.importItems(
                { accountId: 'other', items, balance: 0 },
                request,
            ),
        ).rejects.toThrow('This account is not linked');
    });

    it('treats one bank transfer as two operations written down by hand', async () => {
        await link();
        const paidAt = new Date(Date.now() - 60 * 60 * 1000);
        await model.collection.updateOne(
            { userId },
            {
                $set: {
                    transactions: [
                        {
                            id: 'rent',
                            transactionType: 'expense',
                            value: 16000,
                            date: paidAt.toISOString(),
                            categorie: 'housing',
                            description: 'Квартира',
                            cardId: 'mono',
                            essential: true,
                        },
                        {
                            id: 'utilities',
                            transactionType: 'expense',
                            value: 4760,
                            date: paidAt.toISOString(),
                            categorie: 'utilities',
                            description: 'Коммуналка',
                            cardId: 'mono',
                            essential: true,
                        },
                    ],
                },
            },
        );
        const result = await service.importItems(
            {
                accountId: 'black-uah',
                balance: 0,
                items: [
                    {
                        id: 'rent-transfer',
                        time: Math.floor(paidAt.getTime() / 1000),
                        description: 'Любов Іванівна Орендар',
                        mcc: 4829,
                        amount: -2_076_000,
                        balance: 0,
                    },
                ],
            },
            request,
        );

        expect(result).toEqual({ added: 0, linked: 1 });
        const stored = (await read()).transactions as unknown as {
            id: string;
            bankId?: string;
        }[];
        expect(stored.map((item) => [item.id, item.bankId])).toEqual([
            ['rent', 'rent-transfer'],
            ['utilities', 'rent-transfer'],
        ]);
    });

    it('marks unpaid bills as paid when the bank payment covers them', async () => {
        await link();
        await model.collection.updateOne(
            { userId },
            {
                $set: {
                    essentialsArray: [
                        {
                            id: 'b-rent',
                            title: 'Квартира',
                            amount: 16000,
                            checked: false,
                            category: 'housing',
                        },
                        {
                            id: 'b-utilities',
                            title: 'Коммуналка',
                            amount: 4760,
                            checked: false,
                            category: 'utilities',
                        },
                        {
                            id: 'b-net',
                            title: 'Інтернет',
                            amount: 300,
                            checked: false,
                        },
                    ],
                },
            },
        );
        const time = Math.floor(Date.now() / 1000) - 60;
        await service.importItems(
            {
                accountId: 'black-uah',
                balance: 0,
                items: [
                    {
                        id: 'rent-transfer',
                        time,
                        description: 'Любов Іванівна Орендар',
                        mcc: 4829,
                        amount: -2_076_000,
                        balance: 0,
                    },
                ],
            },
            request,
        );

        const stored = (await model.collection.findOne({
            userId,
        })) as unknown as {
            essentialsArray: {
                id: string;
                checked: boolean;
                paymentTransactionId?: string;
            }[];
            transactions: {
                id: string;
                value: number;
                description: string;
                essential?: boolean;
                bankId?: string;
            }[];
            totalSpend: number;
        };
        expect(
            stored.essentialsArray.map((bill) => [
                bill.id,
                bill.checked,
                bill.paymentTransactionId,
            ]),
        ).toEqual([
            ['b-rent', true, 'mono-rent-transfer'],
            ['b-utilities', true, 'mono-rent-transfer-2'],
            ['b-net', false, undefined],
        ]);
        expect(
            stored.transactions
                .map((item) => [
                    item.id,
                    item.value,
                    item.description,
                    item.essential,
                    item.bankId,
                ])
                .sort(),
        ).toEqual([
            ['mono-rent-transfer', 16000, 'Квартира', true, 'rent-transfer'],
            ['mono-rent-transfer-2', 4760, 'Коммуналка', true, 'rent-transfer'],
        ]);
        expect(stored.totalSpend).toBe(20760);

        const again = await service.importItems(
            {
                accountId: 'black-uah',
                balance: 0,
                items: [
                    {
                        id: 'rent-transfer',
                        time,
                        description: 'Любов Іванівна Орендар',
                        mcc: 4829,
                        amount: -2_076_000,
                        balance: 0,
                    },
                ],
            },
            request,
        );
        expect(again).toEqual({ added: 0, linked: 0 });
    });

    it('joins both halves of a move between two linked cards into one transfer', async () => {
        await service.setLinks(
            {
                links: [
                    {
                        accountId: 'black-uah',
                        cardId: 'mono',
                        currencyCode: 980,
                        balance: 100_000,
                        creditLimit: 0,
                    },
                    {
                        accountId: 'white-uah',
                        cardId: 'cash',
                        currencyCode: 980,
                        balance: 50_000,
                        creditLimit: 0,
                    },
                ],
            },
            request,
        );
        const secret = (await read()).monobankWebhook!.secret;
        const half = (
            account: string,
            id: string,
            amount: number,
            balance: number,
        ) => ({
            type: 'StatementItem',
            data: {
                account,
                statementItem: {
                    id,
                    time: Math.floor(Date.now() / 1000) - 30,
                    description: 'Переказ між своїми картками',
                    mcc: 4829,
                    amount,
                    balance,
                },
            },
        });

        await service.handleWebhook(
            secret,
            half('black-uah', 'out', -500, 99_500),
        );
        await service.handleWebhook(
            secret,
            half('white-uah', 'in', 500, 50_500),
        );
        await service.handleWebhook(
            secret,
            half('white-uah', 'in', 500, 50_500),
        );
        await service.handleWebhook(
            secret,
            half('black-uah', 'out', -500, 99_500),
        );

        const stored = await read();
        expect(stored.transactions).toHaveLength(1);
        expect(stored.transactions[0]).toEqual(
            expect.objectContaining({
                id: 'mono-in',
                transactionType: 'transfer',
                value: 5,
                cardId: 'mono',
            }),
        );
        expect(
            (stored.transactions[0] as unknown as { toCardId: string })
                .toCardId,
        ).toBe('cash');
        expect(stored.totalSpend).toBe(0);
        expect(stored.totalIncome).toBe(0);
        expect(stored.cards.map((card) => card.balance)).toEqual([995, 505]);
        expect(stored.totalAmount).toBe(1500);
    });

    it('a move between own cards that matched a bill gives the bill back', async () => {
        await service.setLinks(
            {
                links: [
                    {
                        accountId: 'black-uah',
                        cardId: 'mono',
                        currencyCode: 980,
                        balance: 100_000,
                        creditLimit: 0,
                    },
                    {
                        accountId: 'white-uah',
                        cardId: 'cash',
                        currencyCode: 980,
                        balance: 50_000,
                        creditLimit: 0,
                    },
                ],
            },
            request,
        );
        await model.collection.updateOne(
            { userId },
            {
                $set: {
                    essentialsArray: [
                        {
                            id: 'net',
                            title: 'Інтернет',
                            amount: 300,
                            checked: false,
                        },
                    ],
                },
            },
        );
        const secret = (await read()).monobankWebhook!.secret;
        const half = (
            account: string,
            id: string,
            amount: number,
            balance: number,
        ) => ({
            type: 'StatementItem',
            data: {
                account,
                statementItem: {
                    id,
                    time: Math.floor(Date.now() / 1000) - 30,
                    description: 'Переказ',
                    mcc: 4829,
                    amount,
                    balance,
                },
            },
        });

        await service.handleWebhook(
            secret,
            half('black-uah', 'out', -30_000, 70_000),
        );
        expect(
            (
                (await model.collection.findOne({ userId })) as unknown as {
                    essentialsArray: { checked: boolean }[];
                }
            ).essentialsArray[0].checked,
        ).toBe(true);
        await service.handleWebhook(
            secret,
            half('white-uah', 'in', 30_000, 80_000),
        );

        const stored = (await model.collection.findOne({
            userId,
        })) as unknown as {
            essentialsArray: {
                checked: boolean;
                paymentTransactionId?: string;
            }[];
            transactions: { transactionType: string; value: number }[];
            totalSpend: number;
            totalIncome: number;
        };
        expect(stored.essentialsArray[0]).toEqual({
            id: 'net',
            title: 'Інтернет',
            amount: 300,
            checked: false,
        });
        expect(
            stored.transactions.map((item) => [
                item.transactionType,
                item.value,
            ]),
        ).toEqual([['transfer', 300]]);
        expect(stored.totalSpend).toBe(0);
        expect(stored.totalIncome).toBe(0);
    });

    it('salary from the bank marks the matching expected income as received', async () => {
        await link();
        await model.collection.updateOne(
            { userId },
            {
                $set: {
                    expectedIncomes: [
                        {
                            id: 'salary',
                            title: 'Зарплата',
                            amount: 25000,
                            day: 30,
                            recurring: true,
                            received: false,
                        },
                    ],
                },
            },
        );
        await service.importItems(
            {
                accountId: 'black-uah',
                balance: 2_600_000,
                items: [
                    {
                        id: 'pay',
                        time: Math.floor(Date.now() / 1000) - 60,
                        description: 'ТОВ Роботодавець',
                        mcc: 4829,
                        amount: 2_500_000,
                        balance: 2_600_000,
                    },
                ],
            },
            request,
        );
        const stored = (await model.collection.findOne({
            userId,
        })) as unknown as {
            expectedIncomes: { received: boolean; transactionId?: string }[];
            transactions: { id: string; description: string }[];
            totalIncome: number;
        };
        expect(stored.expectedIncomes[0]).toEqual(
            expect.objectContaining({
                received: true,
                transactionId: 'mono-pay',
            }),
        );
        expect(stored.transactions[0]).toEqual(
            expect.objectContaining({
                id: 'mono-pay',
                description: 'Зарплата',
            }),
        );
        expect(stored.totalIncome).toBe(25000);
    });

    it('deleting, restoring and editing a bank operation keeps the linked card at the bank balance', async () => {
        await link();
        const secret = (await read()).monobankWebhook!.secret;
        await service.handleWebhook(secret, event('op1', -45_50, 1_189_06));
        const transactions = new TransactionsService(
            {} as never,
            model as never,
            new CalculationService(),
        );
        const balance = async () =>
            (await read()).cards.find((card) => card.id === 'mono')?.balance;

        await transactions.updateTransaction(
            {
                transactionId: 'mono-op1',
                transactionType: 'expense',
                value: 40,
                categorie: 'groceries',
                description: 'Сільпо',
                date: new Date('2026-12-18T09:51:00.000Z'),
                cardId: 'mono',
            } as never,
            request,
        );
        expect(await balance()).toBe(1189.06);
        expect((await read()).totalSpend).toBe(40);

        await transactions.deleteTransaction(
            { transactionId: 'mono-op1' },
            request,
        );
        expect(await balance()).toBe(1189.06);
        expect((await read()).totalSpend).toBe(0);
        expect((await service.getLinks(request)).dismissed).toEqual(['op1']);

        await transactions.restoreTransaction(
            { transactionId: 'mono-op1' },
            request,
        );
        expect(await balance()).toBe(1189.06);
        expect((await read()).transactions.map((item) => item.id)).toEqual([
            'mono-op1',
        ]);
        expect((await service.getLinks(request)).dismissed).toEqual([]);
    });

    it('a transfer recorded by hand takes over the expense the bank already wrote', async () => {
        await link();
        const secret = (await read()).monobankWebhook!.secret;
        await service.handleWebhook(
            secret,
            event('cash', -500_00, 734_56, 6011),
        );
        const cardsService = new CardsService(model as never);
        const before = await read();
        const cash = before.cards.find((card) => card.id !== 'mono')!;

        const result = await cardsService.transfer(
            {
                fromCardId: 'mono',
                toCardId: cash.id,
                amount: 500,
                date: '2026-12-18T10:00:00.000Z',
            },
            request,
        );

        const stored = await read();
        expect(stored.transactions).toEqual([
            expect.objectContaining({
                id: 'mono-cash',
                transactionType: 'transfer',
                cardId: 'mono',
                toCardId: cash.id,
            }),
        ]);
        expect(stored.cards.find((card) => card.id === 'mono')?.balance).toBe(
            734.56,
        );
        expect(stored.cards.find((card) => card.id === cash.id)?.balance).toBe(
            cash.balance + 500,
        );
        expect(stored.totalSpend).toBe(0);
        expect((result as { updatedTotals?: unknown }).updatedTotals).toEqual({
            totalSpend: 0,
            totalIncome: 0,
        });
    });

    it('an expense typed by hand after the bank sent it is merged, not counted twice', async () => {
        await link();
        const secret = (await read()).monobankWebhook!.secret;
        await service.handleWebhook(secret, event('op1', -45_50, 1_189_06));
        const transactions = new TransactionsService(
            {} as never,
            model as never,
            new CalculationService(),
        );

        await transactions.newTransaction(
            {
                id: 'typed',
                transactionType: 'expense',
                value: 45.5,
                categorie: 'restaurant',
                description: 'обід',
                date: new Date('2026-12-18T10:30:00.000Z'),
                cardId: 'mono',
            } as never,
            request,
        );

        const stored = await read();
        expect(stored.transactions).toEqual([
            expect.objectContaining({
                id: 'typed',
                bankId: 'op1',
                categorie: 'restaurant',
                description: 'обід',
            }),
        ]);
        expect(stored.cards.find((card) => card.id === 'mono')?.balance).toBe(
            1189.06,
        );
        expect(stored.totalSpend).toBe(45.5);
    });
});
