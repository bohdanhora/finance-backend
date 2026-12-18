import 'reflect-metadata';
import { AuthenticatedRequest } from 'src/app.controller';
import {
    EssentialItemDto,
    EssentialsType,
} from './dtos/essential-payments.dto';
import {
    PurchasePaymentSource,
    SavingsCurrency,
    SavingsOperationType,
    SavingsStorage,
} from './dtos/savings.dto';
import { CalculationService } from './helpers/calculation.service';
import { TransactionsService } from './transactions.service';
import { TransactionDto, TransactionType } from './dtos/transaction.dto';

describe('TransactionsService essential payments', () => {
    const request = {
        userId: '507f1f77bcf86cd799439011',
    } as AuthenticatedRequest;

    it('deducts the actual amount once and returns it when payment is undone', async () => {
        const userData: Record<string, any> = {
            totalAmount: 10_000,
            totalIncome: 10_000,
            totalSpend: 0,
            essentialsArray: [
                {
                    id: 'utilities',
                    title: 'Utilities',
                    amount: 4_000,
                    checked: false,
                },
            ],
            nextMonthEssentialsArray: [],
            transactions: [],
            set: jest.fn((field: string, value: unknown) => {
                userData[field] = value;
            }),
            save: jest.fn().mockResolvedValue(undefined),
        };
        const transactionsModel = {
            findOne: jest.fn().mockResolvedValue(userData),
        };
        const service = new TransactionsService(
            {} as never,
            transactionsModel as never,
            new CalculationService(),
        );

        const paid = await service.setCheckedEssentalPayments(
            {
                type: EssentialsType.THIS_MONTH,
                item: {
                    id: 'utilities',
                    checked: true,
                    actualAmount: 3_200,
                },
            },
            request,
        );

        expect(paid.updatedTotals).toEqual({
            totalAmount: 6_800,
            totalIncome: 10_000,
            totalSpend: 3_200,
        });
        expect(paid.updatedItems[0]).toEqual(
            expect.objectContaining({
                checked: true,
                amount: 4_000,
                paidAmount: 3_200,
            }),
        );
        expect(typeof paid.updatedItems[0].paymentTransactionId).toBe('string');
        expect(paid.updatedTransactions).toHaveLength(1);
        expect(paid.updatedTransactions[0]).toEqual(
            expect.objectContaining({
                value: 3_200,
                categorie: 'essentials',
                description: 'Utilities',
            }),
        );

        await service.setCheckedEssentalPayments(
            {
                type: EssentialsType.THIS_MONTH,
                item: {
                    id: 'utilities',
                    checked: true,
                    actualAmount: 3_200,
                },
            },
            request,
        );
        expect(userData.totalAmount).toBe(6_800);
        expect(userData.transactions).toHaveLength(1);

        const undone = await service.setCheckedEssentalPayments(
            {
                type: EssentialsType.THIS_MONTH,
                item: { id: 'utilities', checked: false },
            },
            request,
        );

        expect(undone.updatedTotals).toEqual({
            totalAmount: 10_000,
            totalIncome: 10_000,
            totalSpend: 0,
        });
        expect(undone.updatedItems[0]).toEqual({
            id: 'utilities',
            title: 'Utilities',
            amount: 4_000,
            checked: false,
        });
        expect(undone.updatedTransactions).toHaveLength(0);
    });
});

describe('TransactionsService essential payments from the bank', () => {
    const request = {
        userId: '507f1f77bcf86cd799439011',
    } as AuthenticatedRequest;

    it('ticking a bill links an operation that already came from the bank and unticking keeps it', async () => {
        const bankDate = new Date(
            Date.now() - 2 * 60 * 60 * 1000,
        ).toISOString();
        const userData: Record<string, any> = {
            totalAmount: 62.51,
            totalIncome: 0,
            totalSpend: 4_760,
            cards: [
                {
                    id: 'white',
                    name: 'White',
                    skin: 'default',
                    balance: 62.51,
                    createdAt: bankDate,
                },
            ],
            essentialsArray: [
                {
                    id: 'utilities',
                    title: 'Коммуналка',
                    amount: 4_760,
                    checked: false,
                    category: 'utilities',
                },
            ],
            nextMonthEssentialsArray: [],
            transactions: [
                {
                    id: 'mono-op',
                    transactionType: 'expense',
                    value: 4_760,
                    date: bankDate,
                    categorie: 'other',
                    description: 'Переказ',
                    cardId: 'white',
                    source: 'monobank',
                },
            ],
            set: jest.fn((field: string, value: unknown) => {
                userData[field] = value;
            }),
            save: jest.fn().mockResolvedValue(undefined),
        };
        const service = new TransactionsService(
            {} as never,
            { findOne: jest.fn().mockResolvedValue(userData) } as never,
            new CalculationService(),
        );

        const paid = await service.setCheckedEssentalPayments(
            {
                type: EssentialsType.THIS_MONTH,
                item: {
                    id: 'utilities',
                    checked: true,
                    actualAmount: 4_760,
                    cardId: 'white',
                },
            },
            request,
        );

        expect(paid.updatedTotals).toEqual({
            totalAmount: 62.51,
            totalIncome: 0,
            totalSpend: 4_760,
        });
        expect(paid.updatedItems[0]).toEqual(
            expect.objectContaining({
                checked: true,
                paymentTransactionId: 'mono-op',
            }),
        );
        expect(paid.updatedTransactions).toHaveLength(1);
        expect(paid.updatedTransactions[0]).toEqual(
            expect.objectContaining({
                id: 'mono-op',
                essential: true,
                description: 'Коммуналка',
                categorie: 'utilities',
            }),
        );

        const undone = await service.setCheckedEssentalPayments(
            {
                type: EssentialsType.THIS_MONTH,
                item: { id: 'utilities', checked: false },
            },
            request,
        );
        expect(undone.updatedTotals).toEqual({
            totalAmount: 62.51,
            totalIncome: 0,
            totalSpend: 4_760,
        });
        expect(undone.updatedItems[0].checked).toBe(false);
        expect(undone.updatedTransactions).toHaveLength(1);
        expect(undone.updatedTransactions[0].essential).toBeUndefined();
        expect((userData.cards as { balance: number }[])[0].balance).toBe(
            62.51,
        );
    });
});

describe('TransactionsService essential categories', () => {
    const request = {
        userId: '507f1f77bcf86cd799439011',
    } as AuthenticatedRequest;

    const createService = (userData: Record<string, any>) => {
        const transactionsModel = {
            findOne: jest.fn().mockResolvedValue(userData),
            updateOne: jest.fn().mockResolvedValue(undefined),
        };
        return new TransactionsService(
            {} as never,
            transactionsModel as never,
            new CalculationService(),
        );
    };

    const essentialsOf = (userData: Record<string, unknown>) =>
        userData.essentialsArray as EssentialItemDto[];
    const transactionsOf = (userData: Record<string, unknown>) =>
        userData.transactions as TransactionDto[];

    const createUserData = (category?: string) => {
        const userData: Record<string, any> = {
            totalAmount: 10_000,
            totalIncome: 10_000,
            totalSpend: 0,
            essentialsArray: [
                {
                    id: 'netflix',
                    title: 'Netflix',
                    amount: 300,
                    checked: false,
                    ...(category ? { category } : {}),
                },
            ],
            nextMonthEssentialsArray: [],
            transactions: [],
            set: jest.fn((field: string, value: unknown) => {
                userData[field] = value;
            }),
            save: jest.fn().mockResolvedValue(undefined),
        };
        return userData;
    };

    it('clears unpaid bills at once and keeps the paid ones', async () => {
        const userData = createUserData();
        const paid = {
            id: 'paid',
            title: 'Paid',
            amount: 100,
            checked: true,
            paidAmount: 100,
        };
        (userData.essentialsArray as object[]).push(paid);

        const result = await createService(userData).clearEssentials(
            { type: EssentialsType.THIS_MONTH },
            request,
        );

        expect(result.removedCount).toBe(1);
        expect(result.updatedItems).toEqual([paid]);
    });

    it('books the payment under the bill category and marks it essential', async () => {
        const userData = createUserData('subscriptions');
        const paid = await createService(userData).setCheckedEssentalPayments(
            {
                type: EssentialsType.THIS_MONTH,
                item: { id: 'netflix', checked: true, actualAmount: 300 },
            },
            request,
        );

        expect(paid.updatedTransactions[0]).toEqual(
            expect.objectContaining({
                categorie: 'subscriptions',
                essential: true,
            }),
        );
    });

    it('moves an already paid bill and its transaction to a new category', async () => {
        const userData = createUserData();
        const service = createService(userData);
        await service.setCheckedEssentalPayments(
            {
                type: EssentialsType.THIS_MONTH,
                item: { id: 'netflix', checked: true, actualAmount: 300 },
            },
            request,
        );
        expect(transactionsOf(userData)[0].categorie).toBe('essentials');

        const paidItem = essentialsOf(userData)[0];
        const updated = await service.updateEssential(
            {
                type: EssentialsType.THIS_MONTH,
                item: { ...paidItem, category: 'subscriptions' },
            },
            request,
        );

        expect(updated.updatedItems[0]).toEqual(
            expect.objectContaining({
                checked: true,
                paidAmount: 300,
                category: 'subscriptions',
            }),
        );
        expect(updated.updatedTransactions?.[0]).toEqual(
            expect.objectContaining({
                categorie: 'subscriptions',
                essential: true,
                value: 300,
            }),
        );
        expect(userData.totalAmount).toBe(9_700);
    });

    it('still refuses to change the amount of a paid bill', async () => {
        const userData = createUserData();
        const service = createService(userData);
        await service.setCheckedEssentalPayments(
            {
                type: EssentialsType.THIS_MONTH,
                item: { id: 'netflix', checked: true, actualAmount: 300 },
            },
            request,
        );

        await expect(
            service.updateEssential(
                {
                    type: EssentialsType.THIS_MONTH,
                    item: { ...essentialsOf(userData)[0], amount: 500 },
                },
                request,
            ),
        ).rejects.toThrow('Reverse the essential payment before updating it');
    });
});

describe('TransactionsService expected incomes', () => {
    const request = {
        userId: '507f1f77bcf86cd799439011',
    } as AuthenticatedRequest;

    const createService = (overrides: Record<string, any> = {}) => {
        const userData: Record<string, any> = {
            totalAmount: 1_000,
            totalIncome: 1_000,
            totalSpend: 0,
            essentialsArray: [],
            nextMonthEssentialsArray: [],
            expectedIncomes: [
                {
                    id: 'salary-15',
                    title: 'Salary',
                    amount: 40_000,
                    day: 15,
                    recurring: true,
                    received: false,
                },
            ],
            transactions: [],
            set: jest.fn((field: string, value: unknown) => {
                userData[field] = value;
            }),
            save: jest.fn().mockResolvedValue(undefined),
            ...overrides,
        };
        const transactionsModel = {
            findOne: jest.fn().mockResolvedValue(userData),
            updateOne: jest.fn().mockResolvedValue({ acknowledged: true }),
        };
        const service = new TransactionsService(
            {} as never,
            transactionsModel as never,
            new CalculationService(),
        );

        return { service, transactionsModel, userData };
    };

    it('turns a received income into a real transaction and undoes exactly that', async () => {
        const { service, userData } = createService();

        const received = await service.setExpectedIncomeReceived(
            { id: 'salary-15', received: true, actualAmount: 38_500 },
            request,
        );

        expect(received.updatedTotals).toEqual({
            totalAmount: 39_500,
            totalIncome: 39_500,
            totalSpend: 0,
        });
        expect(received.updatedItems[0]).toEqual(
            expect.objectContaining({
                received: true,
                amount: 40_000,
                receivedAmount: 38_500,
            }),
        );
        expect(received.updatedTransactions[0]).toEqual(
            expect.objectContaining({
                transactionType: TransactionType.INCOME,
                value: 38_500,
                categorie: 'income',
                description: 'Salary',
            }),
        );

        await expect(
            service.deleteTransaction(
                { transactionId: received.updatedItems[0].transactionId! },
                request,
            ),
        ).rejects.toThrow('Undo received income');

        const undone = await service.setExpectedIncomeReceived(
            { id: 'salary-15', received: false },
            request,
        );

        expect(undone.updatedTotals).toEqual({
            totalAmount: 1_000,
            totalIncome: 1_000,
            totalSpend: 0,
        });
        expect(undone.updatedItems[0]).toEqual({
            id: 'salary-15',
            title: 'Salary',
            amount: 40_000,
            day: 15,
            recurring: true,
            received: false,
        });
        expect(userData.transactions).toHaveLength(0);
    });

    it('can mark income as received without touching the balance', async () => {
        const { service } = createService();

        const result = await service.setExpectedIncomeReceived(
            {
                id: 'salary-15',
                received: true,
                actualAmount: 40_000,
                addToBalance: false,
            },
            request,
        );

        expect(result.updatedTotals.totalAmount).toBe(1_000);
        expect(result.updatedTransactions).toHaveLength(0);
        expect(result.updatedItems[0]).not.toHaveProperty('transactionId');

        const undone = await service.setExpectedIncomeReceived(
            { id: 'salary-15', received: false },
            request,
        );
        expect(undone.updatedTotals.totalAmount).toBe(1_000);
    });

    it('refuses to undo income that has already been spent', async () => {
        const { service, userData } = createService();

        await service.setExpectedIncomeReceived(
            { id: 'salary-15', received: true, actualAmount: 40_000 },
            request,
        );
        (userData.cards as { balance: number }[])[0].balance = 500;
        userData.totalAmount = 500;

        await expect(
            service.setExpectedIncomeReceived(
                { id: 'salary-15', received: false },
                request,
            ),
        ).rejects.toThrow('Not enough money on the card to undo this income');
    });

    it('keeps the list in payday order and locks received items', async () => {
        const { service, transactionsModel, userData } = createService();

        const added = await service.addExpectedIncome(
            {
                item: {
                    id: 'advance-1',
                    title: 'Advance',
                    amount: 20_000,
                    day: 1,
                    recurring: true,
                },
            },
            request,
        );

        expect(added.updatedItems.map((income) => income.id)).toEqual([
            'advance-1',
            'salary-15',
        ]);
        expect(transactionsModel.updateOne).toHaveBeenCalledWith(
            { userId: request.userId },
            { $set: { expectedIncomes: added.updatedItems } },
        );

        userData.expectedIncomes = [
            {
                id: 'salary-15',
                title: 'Salary',
                amount: 40_000,
                day: 15,
                recurring: true,
                received: true,
            },
        ];
        await expect(
            service.removeExpectedIncome('salary-15', request),
        ).rejects.toThrow('Mark the income as not received');
    });

    it('lets a received income change only its schedule and title', async () => {
        const { service, userData } = createService();
        userData.expectedIncomes = [
            {
                id: 'salary-15',
                title: 'Salary',
                amount: 40_000,
                day: 15,
                recurring: true,
                received: true,
                receivedAmount: 39_500,
                transactionId: 'tx-1',
                cardId: 'card-a',
            },
        ];

        const result = await service.updateExpectedIncome(
            {
                item: {
                    id: 'salary-15',
                    title: 'Old salary',
                    amount: 1,
                    day: 28,
                    recurring: false,
                    cardId: 'card-b',
                },
            },
            request,
        );

        expect(result.updatedItems).toEqual([
            {
                id: 'salary-15',
                title: 'Old salary',
                amount: 40_000,
                day: 28,
                recurring: false,
                received: true,
                receivedAmount: 39_500,
                transactionId: 'tx-1',
                cardId: 'card-a',
            },
        ]);
    });

    it('clears the list in one write and keeps received incomes', async () => {
        const { service, transactionsModel, userData } = createService();
        const received = {
            id: 'bonus-1',
            title: 'Bonus',
            amount: 5_000,
            day: 1,
            recurring: false,
            received: true,
        };
        userData.expectedIncomes = [
            ...(userData.expectedIncomes as object[]),
            received,
        ];

        const result = await service.clearExpectedIncomes(request);

        expect(result.removedCount).toBe(1);
        expect(result.updatedItems).toEqual([received]);
        expect(transactionsModel.updateOne).toHaveBeenCalledTimes(1);
        expect(transactionsModel.updateOne).toHaveBeenCalledWith(
            { userId: request.userId },
            { $set: { expectedIncomes: [received] } },
        );
    });
});

describe('TransactionsService shared savings', () => {
    const request = {
        userId: '507f1f77bcf86cd799439011',
    } as AuthenticatedRequest;
    const date = '2026-09-02T12:00:00.000Z';

    const createService = (userData: Record<string, any>) => {
        const completeUserData = {
            totalAmount: 500_000,
            totalIncome: 500_000,
            totalSpend: 0,
            transactions: [],
            savingsGoals: [],
            savingsOperations: [],
            save: jest.fn().mockResolvedValue(undefined),
            ...userData,
        };
        const transactionsModel = {
            findOne: jest.fn().mockResolvedValue(completeUserData),
            updateOne: jest.fn().mockResolvedValue({ acknowledged: true }),
        };
        const service = new TransactionsService(
            {} as never,
            transactionsModel as never,
            new CalculationService(),
        );

        return { service, transactionsModel, userData: completeUserData };
    };

    it('adds savings without assigning them to a goal', async () => {
        const { service, transactionsModel } = createService({
            savingsGoals: [],
            savingsOperations: [],
        });
        const item = {
            id: 'deposit-1',
            type: SavingsOperationType.DEPOSIT,
            storage: SavingsStorage.CARD,
            amount: 300_000,
            currency: SavingsCurrency.UAH,
            date,
        };

        const result = await service.addSavingsOperation(
            { item, balanceAmount: 300_000 },
            request,
        );

        expect(typeof result.updatedOperations[0].linkedTransactionId).toBe(
            'string',
        );
        expect(result.updatedOperations[0]).toEqual({
            ...item,
            balanceAmount: 300_000,
            linkedTransactionId:
                result.updatedOperations[0].linkedTransactionId,
        });
        expect(result.updatedTransactions[0]).toEqual(
            expect.objectContaining({
                transactionType: TransactionType.EXPENSE,
                value: 300_000,
                categorie: 'savings',
                savingsOperationId: item.id,
            }),
        );
        expect(result.updatedTotals).toEqual({
            totalAmount: 200_000,
            totalIncome: 500_000,
            totalSpend: 300_000,
        });
        expect(transactionsModel.updateOne).toHaveBeenCalledWith(
            { userId: request.userId },
            {
                $set: {
                    savingsOperations: result.updatedOperations,
                    transactions: result.updatedTransactions,
                    cards: result.updatedCards,
                    totalAmount: 200_000,
                    totalIncome: 500_000,
                    totalSpend: 300_000,
                },
            },
        );
    });

    it('adds external cash savings without changing the main balance', async () => {
        const { service, transactionsModel } = createService({
            totalAmount: 200,
            totalIncome: 200,
        });
        const item = {
            id: 'external-cash',
            type: SavingsOperationType.DEPOSIT,
            storage: SavingsStorage.CASH,
            amount: 1_000,
            currency: SavingsCurrency.USD,
            date,
        };

        const result = await service.addSavingsOperation(
            { item, affectsMainBalance: false },
            request,
        );

        expect(result.updatedOperations).toEqual([item]);
        expect(result.updatedTransactions).toEqual([]);
        expect(result.updatedTotals).toEqual({
            totalAmount: 200,
            totalIncome: 200,
            totalSpend: 0,
        });
        expect(transactionsModel.updateOne).toHaveBeenCalledWith(
            { userId: request.userId },
            {
                $set: {
                    savingsOperations: [item],
                    transactions: [],
                    cards: [expect.objectContaining({ balance: 200 })],
                    totalAmount: 200,
                    totalIncome: 200,
                    totalSpend: 0,
                },
            },
        );
    });

    it('uses legacy goal movements as part of the shared balance', async () => {
        const { service } = createService({
            savingsGoals: [],
            savingsOperations: [
                {
                    id: 'legacy-a',
                    goalId: 'goal-a',
                    type: SavingsOperationType.DEPOSIT,
                    storage: SavingsStorage.CARD,
                    amount: 100_000,
                    currency: SavingsCurrency.UAH,
                    date,
                },
                {
                    id: 'legacy-b',
                    goalId: 'goal-b',
                    type: SavingsOperationType.DEPOSIT,
                    storage: SavingsStorage.CARD,
                    amount: 50_000,
                    currency: SavingsCurrency.UAH,
                    date,
                },
            ],
        });

        const result = await service.addSavingsOperation(
            {
                item: {
                    id: 'withdrawal-1',
                    type: SavingsOperationType.WITHDRAWAL,
                    storage: SavingsStorage.CARD,
                    amount: 120_000,
                    currency: SavingsCurrency.UAH,
                    date,
                },
                balanceAmount: 120_000,
            },
            request,
        );

        expect(
            result.updatedOperations.map((operation) => operation.id),
        ).toContain('withdrawal-1');
        expect(result.updatedTotals.totalAmount).toBe(620_000);
        expect(result.updatedTransactions[0]).toEqual(
            expect.objectContaining({
                transactionType: TransactionType.INCOME,
                value: 120_000,
                categorie: 'savings',
            }),
        );
    });

    it('does not withdraw card savings from the cash balance', async () => {
        const { service } = createService({
            savingsOperations: [
                {
                    id: 'cash-deposit',
                    type: SavingsOperationType.DEPOSIT,
                    storage: SavingsStorage.CASH,
                    amount: 1_000,
                    currency: SavingsCurrency.UAH,
                    date,
                },
            ],
        });

        await expect(
            service.addSavingsOperation(
                {
                    item: {
                        id: 'card-withdrawal',
                        type: SavingsOperationType.WITHDRAWAL,
                        storage: SavingsStorage.CARD,
                        amount: 1,
                        currency: SavingsCurrency.UAH,
                        date,
                    },
                    balanceAmount: 1,
                },
                request,
            ),
        ).rejects.toThrow('Not enough savings in the selected storage');
    });

    it('does not withdraw one currency from another currency balance', async () => {
        const { service } = createService({
            savingsOperations: [
                {
                    id: 'cash-uah-deposit',
                    type: SavingsOperationType.DEPOSIT,
                    storage: SavingsStorage.CASH,
                    amount: 10_000,
                    currency: SavingsCurrency.UAH,
                    date,
                },
            ],
        });

        await expect(
            service.addSavingsOperation(
                {
                    item: {
                        id: 'cash-usd-withdrawal',
                        type: SavingsOperationType.WITHDRAWAL,
                        storage: SavingsStorage.CASH,
                        amount: 1,
                        currency: SavingsCurrency.USD,
                        date,
                    },
                    affectsMainBalance: false,
                },
                request,
            ),
        ).rejects.toThrow('Not enough savings in the selected storage');
    });

    it('withdraws external cash without changing the main balance', async () => {
        const deposit = {
            id: 'cash-usd-deposit',
            type: SavingsOperationType.DEPOSIT,
            storage: SavingsStorage.CASH,
            amount: 100,
            currency: SavingsCurrency.USD,
            date,
        };
        const withdrawal = {
            id: 'cash-usd-withdrawal',
            type: SavingsOperationType.WITHDRAWAL,
            storage: SavingsStorage.CASH,
            amount: 40,
            currency: SavingsCurrency.USD,
            date,
        };
        const { service } = createService({
            totalAmount: 200,
            totalIncome: 200,
            savingsOperations: [deposit],
        });

        const result = await service.addSavingsOperation(
            { item: withdrawal, affectsMainBalance: false },
            request,
        );

        expect(result.updatedOperations).toEqual([withdrawal, deposit]);
        expect(result.updatedTransactions).toEqual([]);
        expect(result.updatedTotals).toEqual({
            totalAmount: 200,
            totalIncome: 200,
            totalSpend: 0,
        });
    });

    it('moves savings between storages without changing the main balance', async () => {
        const existingDeposit = {
            id: 'cash-deposit',
            type: SavingsOperationType.DEPOSIT,
            storage: SavingsStorage.CASH,
            amount: 1_000,
            currency: SavingsCurrency.UAH,
            date,
        };
        const { service } = createService({
            savingsOperations: [existingDeposit],
        });
        const transfer = {
            id: 'cash-to-card',
            type: SavingsOperationType.TRANSFER,
            storage: SavingsStorage.CASH,
            destinationStorage: SavingsStorage.CARD,
            amount: 400,
            currency: SavingsCurrency.UAH,
            date,
        };

        const result = await service.addSavingsOperation(
            { item: transfer },
            request,
        );

        expect(result.updatedOperations).toEqual([transfer, existingDeposit]);
        expect(result.updatedTransactions).toEqual([]);
        expect(result.updatedTotals).toEqual({
            totalAmount: 500_000,
            totalIncome: 500_000,
            totalSpend: 0,
        });
    });

    it('does not deposit more than the main balance', async () => {
        const { service } = createService({ totalAmount: 100 });

        await expect(
            service.addSavingsOperation(
                {
                    item: {
                        id: 'too-large-deposit',
                        type: SavingsOperationType.DEPOSIT,
                        storage: SavingsStorage.CASH,
                        amount: 101,
                        currency: SavingsCurrency.UAH,
                        date,
                    },
                    balanceAmount: 101,
                },
                request,
            ),
        ).rejects.toThrow('Not enough money on this card');
    });

    it('turns a savings expense into a linked deposit', async () => {
        const { service, userData } = createService({});

        const result = await service.newTransaction(
            {
                id: 'expense-1',
                transactionType: TransactionType.EXPENSE,
                value: 50_000,
                date: new Date(date),
                categorie: 'savings',
                description: 'Emergency fund',
                savingsStorage: SavingsStorage.CARD,
                savingsCurrency: SavingsCurrency.UAH,
            },
            request,
        );

        expect(result.updatedTotals.totalAmount).toBe(450_000);
        expect(result.updatedSavingsOperations[0]).toEqual(
            expect.objectContaining({
                type: SavingsOperationType.DEPOSIT,
                storage: SavingsStorage.CARD,
                amount: 50_000,
                linkedTransactionId: 'expense-1',
            }),
        );
        expect(result.updatedItems[0].savingsOperationId).toBe(
            result.updatedSavingsOperations[0].id,
        );
        expect(userData.save).toHaveBeenCalledTimes(1);
    });

    it('deposits the converted amount when savings are kept in another currency', async () => {
        const { service } = createService({});

        const result = await service.newTransaction(
            {
                id: 'expense-2',
                transactionType: TransactionType.EXPENSE,
                value: 41_000,
                date: new Date(date),
                categorie: 'savings',
                description: 'Dollars under the pillow',
                savingsStorage: SavingsStorage.CASH,
                savingsCurrency: SavingsCurrency.USD,
                savingsAmount: 1_000,
            },
            request,
        );

        expect(result.updatedTotals.totalAmount).toBe(459_000);
        expect(result.updatedSavingsOperations[0]).toEqual(
            expect.objectContaining({
                type: SavingsOperationType.DEPOSIT,
                storage: SavingsStorage.CASH,
                currency: SavingsCurrency.USD,
                amount: 1_000,
                balanceAmount: 41_000,
            }),
        );
    });

    it('deletes a linked savings deposit and its balance expense together', async () => {
        const linkedOperation = {
            id: 'deposit-1',
            type: SavingsOperationType.DEPOSIT,
            storage: SavingsStorage.CARD,
            amount: 100,
            currency: SavingsCurrency.UAH,
            date,
            linkedTransactionId: 'transaction-1',
            balanceAmount: 100,
        };
        const { service, transactionsModel } = createService({
            totalAmount: 400,
            totalIncome: 500,
            totalSpend: 100,
            savingsOperations: [linkedOperation],
            transactions: [
                {
                    id: 'transaction-1',
                    transactionType: TransactionType.EXPENSE,
                    value: 100,
                    date,
                    categorie: 'savings',
                    description: '',
                    savingsOperationId: 'deposit-1',
                },
            ],
        });

        const result = await service.deleteSavingsOperation(
            'deposit-1',
            request,
        );

        expect(result.updatedOperations).toEqual([]);
        expect(result.updatedTransactions).toEqual([]);
        expect(result.updatedTotals).toEqual({
            totalAmount: 500,
            totalIncome: 500,
            totalSpend: 0,
        });
        expect(transactionsModel.updateOne).toHaveBeenCalledWith(
            { userId: request.userId },
            {
                $set: {
                    savingsOperations: [],
                    transactions: [],
                    cards: [expect.objectContaining({ balance: 500 })],
                    totalAmount: 500,
                    totalIncome: 500,
                    totalSpend: 0,
                },
            },
        );
    });

    it('deletes the linked savings operation when its expense is deleted', async () => {
        const linkedOperation = {
            id: 'deposit-1',
            type: SavingsOperationType.DEPOSIT,
            storage: SavingsStorage.CASH,
            amount: 100,
            currency: SavingsCurrency.UAH,
            date,
            linkedTransactionId: 'transaction-1',
            balanceAmount: 100,
        };
        const transaction = {
            id: 'transaction-1',
            transactionType: TransactionType.EXPENSE,
            value: 100,
            date,
            categorie: 'savings',
            description: '',
            savingsOperationId: 'deposit-1',
        };
        const { service, userData } = createService({
            totalAmount: 400,
            totalIncome: 500,
            totalSpend: 100,
            savingsOperations: [linkedOperation],
            transactions: [transaction],
        });

        const result = await service.deleteTransaction(
            { transactionId: transaction.id },
            request,
        );

        expect(result.updatedItems).toEqual([]);
        expect(result.updatedSavingsOperations).toEqual([]);
        expect(result.updatedTotals).toEqual({
            totalAmount: 500,
            totalIncome: 500,
            totalSpend: 0,
        });
        expect(userData.save).toHaveBeenCalledTimes(1);
    });

    it('keeps shared savings when a goal is deleted', async () => {
        const legacyOperation = {
            id: 'legacy-a',
            goalId: 'goal-a',
            type: SavingsOperationType.DEPOSIT,
            storage: SavingsStorage.CASH,
            amount: 10_000,
            currency: SavingsCurrency.UAH,
            date,
        };
        const { service, transactionsModel } = createService({
            savingsGoals: [
                {
                    id: 'goal-a',
                    name: 'GPU',
                    targetAmount: 120_000,
                    currency: SavingsCurrency.UAH,
                    monthlyContribution: 0,
                    createdAt: date,
                },
            ],
            savingsOperations: [legacyOperation],
        });

        const result = await service.deleteSavingsGoal('goal-a', request);

        expect(result.updatedOperations).toEqual([legacyOperation]);
        expect(transactionsModel.updateOne).toHaveBeenCalledWith(
            { userId: request.userId },
            {
                $set: {
                    savingsGoals: [],
                    closedGoals: result.updatedClosedGoals,
                },
            },
        );
    });

    it('deducts a completed goal purchase from the selected savings storage', async () => {
        const deposit = {
            id: 'deposit',
            type: SavingsOperationType.DEPOSIT,
            storage: SavingsStorage.CARD,
            amount: 200,
            currency: SavingsCurrency.USD,
            date,
        };
        const { service, transactionsModel } = createService({
            savingsGoals: [
                {
                    id: 'laptop',
                    name: 'Laptop',
                    targetAmount: 150,
                    currency: SavingsCurrency.USD,
                    monthlyContribution: 0,
                    createdAt: date,
                },
            ],
            savingsOperations: [deposit],
        });

        const result = await service.deleteSavingsGoal('laptop', request, {
            purchasedWithSavings: true,
            deductions: [
                {
                    storage: PurchasePaymentSource.CARD,
                    currency: SavingsCurrency.USD,
                    amount: 150,
                },
            ],
            date,
        });

        expect(result.updatedGoals).toEqual([]);
        expect(result.updatedOperations[0]).toEqual(
            expect.objectContaining({
                type: SavingsOperationType.WITHDRAWAL,
                storage: SavingsStorage.CARD,
                amount: 150,
                currency: SavingsCurrency.USD,
                note: 'Laptop',
            }),
        );
        expect(result.updatedOperations[0]).not.toHaveProperty(
            'linkedTransactionId',
        );
        expect(transactionsModel.updateOne).toHaveBeenCalledWith(
            { userId: request.userId },
            {
                $set: {
                    savingsGoals: [],
                    savingsOperations: result.updatedOperations,
                    closedGoals: result.updatedClosedGoals,
                },
            },
        );
        expect(result.updatedClosedGoals[0]).toEqual(
            expect.objectContaining({
                status: 'bought',
                finalPrice: 150,
                payments: [
                    {
                        source: PurchasePaymentSource.CARD,
                        currency: SavingsCurrency.USD,
                        amount: 150,
                    },
                ],
            }),
        );
        expect(result.updatedClosedGoals[0].goal.id).toBe('laptop');
    });

    it('records a purchase on credit without touching savings', async () => {
        const { service } = createService({
            savingsGoals: [
                {
                    id: 'chair',
                    name: 'Chair',
                    targetAmount: 40000,
                    currency: SavingsCurrency.UAH,
                    monthlyContribution: 0,
                    links: ['https://hotline.ua/chair/'],
                    createdAt: date,
                },
            ],
            savingsOperations: [],
        });

        const result = await service.deleteSavingsGoal('chair', request, {
            purchasedWithSavings: true,
            deductions: [
                {
                    storage: PurchasePaymentSource.CREDIT,
                    currency: SavingsCurrency.UAH,
                    amount: 30000,
                },
                {
                    storage: PurchasePaymentSource.OTHER,
                    currency: SavingsCurrency.UAH,
                    amount: 10000,
                },
            ],
            finalPrice: 39500,
            date,
        });

        expect(result.updatedGoals).toEqual([]);
        expect(result.updatedOperations).toEqual([]);
        expect(result.updatedClosedGoals).toEqual([
            expect.objectContaining({
                status: 'bought',
                finalPrice: 39500,
                date,
                payments: [
                    {
                        source: PurchasePaymentSource.CREDIT,
                        currency: SavingsCurrency.UAH,
                        amount: 30000,
                    },
                    {
                        source: PurchasePaymentSource.OTHER,
                        currency: SavingsCurrency.UAH,
                        amount: 10000,
                    },
                ],
            }),
        ]);
        expect(result.updatedClosedGoals[0].goal.name).toBe('Chair');
    });

    it('keeps a deleted goal in the closed list and restores it', async () => {
        const { service, transactionsModel } = createService({
            savingsGoals: [
                {
                    id: 'bike',
                    name: 'Bike',
                    targetAmount: 900,
                    currency: SavingsCurrency.USD,
                    monthlyContribution: 0,
                    createdAt: date,
                },
            ],
            savingsOperations: [],
        });

        const deleted = await service.deleteSavingsGoal('bike', request, {
            purchasedWithSavings: false,
        });

        expect(deleted.updatedGoals).toEqual([]);
        expect(deleted.updatedClosedGoals).toEqual([
            expect.objectContaining({
                status: 'deleted',
                payments: [],
            }),
        ]);
        expect(deleted.updatedClosedGoals[0].goal.name).toBe('Bike');

        transactionsModel.findOne.mockResolvedValue({
            userId: request.userId,
            savingsGoals: [],
            savingsOperations: [],
            closedGoals: deleted.updatedClosedGoals,
        });

        const restored = await service.restoreClosedGoal(
            deleted.updatedClosedGoals[0].id,
            request,
        );

        expect(restored.updatedGoals).toEqual([
            expect.objectContaining({ id: 'bike', name: 'Bike' }),
        ]);
        expect(restored.updatedClosedGoals).toEqual([]);
    });

    it('supports a purchase split across cash, bank, and currencies', async () => {
        const { service } = createService({
            savingsGoals: [
                {
                    id: 'trip',
                    name: 'Trip',
                    targetAmount: 1000,
                    currency: SavingsCurrency.EUR,
                    monthlyContribution: 0,
                    createdAt: date,
                },
            ],
            savingsOperations: [
                {
                    id: 'card-eur',
                    type: SavingsOperationType.DEPOSIT,
                    storage: SavingsStorage.CARD,
                    amount: 800,
                    currency: SavingsCurrency.EUR,
                    date,
                },
                {
                    id: 'cash-usd',
                    type: SavingsOperationType.DEPOSIT,
                    storage: SavingsStorage.CASH,
                    amount: 250,
                    currency: SavingsCurrency.USD,
                    date,
                },
            ],
        });

        const result = await service.deleteSavingsGoal('trip', request, {
            purchasedWithSavings: true,
            deductions: [
                {
                    storage: PurchasePaymentSource.CARD,
                    currency: SavingsCurrency.EUR,
                    amount: 800,
                },
                {
                    storage: PurchasePaymentSource.CASH,
                    currency: SavingsCurrency.USD,
                    amount: 200,
                },
            ],
        });

        expect(result.updatedOperations.slice(0, 2)).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    type: SavingsOperationType.WITHDRAWAL,
                    storage: SavingsStorage.CARD,
                    currency: SavingsCurrency.EUR,
                    amount: 800,
                }),
                expect.objectContaining({
                    type: SavingsOperationType.WITHDRAWAL,
                    storage: SavingsStorage.CASH,
                    currency: SavingsCurrency.USD,
                    amount: 200,
                }),
            ]),
        );
    });

    it('does not delete a purchased goal when a selected source is short', async () => {
        const { service, transactionsModel } = createService({
            savingsGoals: [
                {
                    id: 'laptop',
                    name: 'Laptop',
                    targetAmount: 150,
                    currency: SavingsCurrency.USD,
                    monthlyContribution: 0,
                    createdAt: date,
                },
            ],
            savingsOperations: [
                {
                    id: 'cash-deposit',
                    type: SavingsOperationType.DEPOSIT,
                    storage: SavingsStorage.CASH,
                    amount: 200,
                    currency: SavingsCurrency.USD,
                    date,
                },
            ],
        });

        await expect(
            service.deleteSavingsGoal('laptop', request, {
                purchasedWithSavings: true,
                deductions: [
                    {
                        storage: PurchasePaymentSource.CARD,
                        currency: SavingsCurrency.USD,
                        amount: 150,
                    },
                ],
            }),
        ).rejects.toThrow('Not enough savings in one of the selected');
        expect(transactionsModel.updateOne).not.toHaveBeenCalled();
    });

    it('checks duplicate deductions against their combined available balance', async () => {
        const { service, transactionsModel } = createService({
            savingsGoals: [
                {
                    id: 'phone',
                    name: 'Phone',
                    targetAmount: 200,
                    currency: SavingsCurrency.USD,
                    monthlyContribution: 0,
                    createdAt: date,
                },
            ],
            savingsOperations: [
                {
                    id: 'card-deposit',
                    type: SavingsOperationType.DEPOSIT,
                    storage: SavingsStorage.CARD,
                    amount: 150,
                    currency: SavingsCurrency.USD,
                    date,
                },
            ],
        });

        await expect(
            service.deleteSavingsGoal('phone', request, {
                purchasedWithSavings: true,
                deductions: [
                    {
                        storage: PurchasePaymentSource.CARD,
                        currency: SavingsCurrency.USD,
                        amount: 100,
                    },
                    {
                        storage: PurchasePaymentSource.CARD,
                        currency: SavingsCurrency.USD,
                        amount: 100,
                    },
                ],
            }),
        ).rejects.toThrow('Not enough savings in one of the selected');
        expect(transactionsModel.updateOne).not.toHaveBeenCalled();
    });
});

describe('TransactionsService currency changes', () => {
    const request = {
        userId: '507f1f77bcf86cd799439011',
    } as AuthenticatedRequest;

    const createService = (overrides: Record<string, any> = {}) => {
        const userData = {
            userId: request.userId,
            currency: SavingsCurrency.UAH,
            totalAmount: 1000,
            totalIncome: 1500,
            totalSpend: 500,
            nextMonthTotalAmount: 2000,
            savePercent: 10,
            lastProcessedMonth: '2026-09',
            defaultEssentialsArray: [],
            essentialsArray: [],
            nextMonthEssentialsArray: [],
            transactions: [],
            savingsGoals: [],
            savingsOperations: [],
            ...overrides,
        };
        const transactionsModel = {
            findOne: jest.fn().mockResolvedValue(userData),
            updateOne: jest.fn().mockResolvedValue({ matchedCount: 1 }),
        };
        const service = new TransactionsService(
            {} as never,
            transactionsModel as never,
            new CalculationService(),
        );

        return { service, transactionsModel, userData };
    };

    it('persists a converted account in one update', async () => {
        const { service, transactionsModel } = createService({
            transactions: [
                {
                    id: 'expense',
                    transactionType: TransactionType.EXPENSE,
                    value: 100,
                    date: new Date('2026-09-02T00:00:00.000Z'),
                    categorie: 'groceries',
                    description: 'Food',
                },
            ],
        });

        const result = await service.changeCurrency(
            {
                fromCurrency: SavingsCurrency.UAH,
                toCurrency: SavingsCurrency.USD,
                conversionRate: 0.025,
            },
            request,
        );

        expect(result.updatedInfo).toEqual(
            expect.objectContaining({
                currency: SavingsCurrency.USD,
                totalAmount: 25,
                totalIncome: 37.5,
                totalSpend: 12.5,
                nextMonthTotalAmount: 50,
            }),
        );
        expect(result.updatedInfo.transactions[0].value).toBe(2.5);
        expect(transactionsModel.updateOne).toHaveBeenCalledWith(
            { userId: request.userId, currency: SavingsCurrency.UAH },
            {
                $set: {
                    currency: SavingsCurrency.USD,
                    monobankLinks: [],
                    cards: [expect.objectContaining({ balance: 25 })],
                    totalAmount: 25,
                    totalIncome: 37.5,
                    totalSpend: 12.5,
                    nextMonthTotalAmount: 50,
                    defaultEssentialsArray: [],
                    essentialsArray: [],
                    nextMonthEssentialsArray: [],
                    expectedIncomes: [],
                    monthHistory: [],
                    transactions: [
                        {
                            id: 'expense',
                            transactionType: TransactionType.EXPENSE,
                            value: 2.5,
                            date: new Date('2026-09-02T00:00:00.000Z'),
                            categorie: 'groceries',
                            description: 'Food',
                            cardId: expect.any(String) as string,
                        },
                    ],
                    savingsOperations: [],
                },
            },
        );
    });

    it('converts category and daily limits with the rest of the account', async () => {
        const { service, transactionsModel } = createService({
            statisticsPreferences: {
                hiddenCategories: ['housing'],
                hiddenTransactions: [],
                categoryLimits: { restaurant: 4000 },
                dailyLimits: { all: 800 },
            },
        });

        await service.changeCurrency(
            {
                fromCurrency: SavingsCurrency.UAH,
                toCurrency: SavingsCurrency.USD,
                conversionRate: 0.025,
            },
            request,
        );

        const [, update] = transactionsModel.updateOne.mock.calls[0] as [
            unknown,
            { $set: { statisticsPreferences: unknown } },
        ];
        expect(update.$set.statisticsPreferences).toEqual({
            hiddenCategories: ['housing'],
            hiddenTransactions: [],
            categoryLimits: { restaurant: 100 },
            dailyLimits: { all: 20 },
        });
    });

    it('initializes a legacy account without changing its amounts', async () => {
        const { service, transactionsModel } = createService({
            currency: undefined,
        });

        const result = await service.changeCurrency(
            {
                fromCurrency: SavingsCurrency.EUR,
                toCurrency: SavingsCurrency.EUR,
            },
            request,
        );

        expect(result.updatedInfo).toEqual(
            expect.objectContaining({
                currency: SavingsCurrency.EUR,
                totalAmount: 1000,
            }),
        );
        expect(transactionsModel.updateOne).toHaveBeenCalledWith(
            {
                userId: request.userId,
                $or: [{ currency: { $exists: false } }, { currency: null }],
            },
            { $set: { currency: SavingsCurrency.EUR, monobankLinks: [] } },
        );
    });

    it('rejects a stale source currency without writing', async () => {
        const { service, transactionsModel } = createService({
            currency: SavingsCurrency.USD,
        });

        await expect(
            service.changeCurrency(
                {
                    fromCurrency: SavingsCurrency.UAH,
                    toCurrency: SavingsCurrency.EUR,
                    conversionRate: 0.9,
                },
                request,
            ),
        ).rejects.toThrow('Currency was changed in another session');
        expect(transactionsModel.updateOne).not.toHaveBeenCalled();
    });

    it('does not convert an already selected target twice', async () => {
        const { service, transactionsModel } = createService({
            currency: SavingsCurrency.USD,
            totalAmount: 25,
        });

        const result = await service.changeCurrency(
            {
                fromCurrency: SavingsCurrency.USD,
                toCurrency: SavingsCurrency.USD,
            },
            request,
        );

        expect(result.updatedInfo.totalAmount).toBe(25);
        expect(transactionsModel.updateOne).not.toHaveBeenCalled();
    });
});
