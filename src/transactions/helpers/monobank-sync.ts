import { TransactionDto, TransactionType } from '../dtos/transaction.dto';
import { categoryByMcc } from './monobank-mcc';

export type MonobankLink = {
    accountId: string;
    cardId: string;
    creditLimit: number;
};

export type MonobankStatementItem = {
    id: string;
    time: number;
    description?: string;
    comment?: string;
    mcc?: number;
    amount: number;
    balance: number;
};

export type MonobankWebhookEvent = {
    type?: string;
    data?: { account?: string; statementItem?: MonobankStatementItem };
};

export const CURRENCY_NUMERIC: Record<string, number> = {
    uah: 980,
    usd: 840,
    eur: 978,
};

export const monobankTransactionId = (statementId: string) =>
    `mono-${statementId}`;

const round = (value: number) => Math.round(value * 100) / 100;

export const linkedCardBalance = (balance: number, creditLimit: number) =>
    round((balance - creditLimit) / 100);

export const importedTransactionOf = (
    item: MonobankStatementItem,
    cardId: string,
): TransactionDto | null => {
    if (!item?.id || !Number.isFinite(item.amount) || item.amount === 0) {
        return null;
    }
    const income = item.amount > 0;
    const description = [item.description, item.comment]
        .map((part) => (part || '').trim())
        .filter(Boolean)
        .join(' · ');

    return {
        id: monobankTransactionId(item.id),
        transactionType: income
            ? TransactionType.INCOME
            : TransactionType.EXPENSE,
        value: round(Math.abs(item.amount) / 100),
        date: new Date(item.time * 1000),
        categorie: income ? 'income' : categoryByMcc(item.mcc ?? 0),
        description,
        cardId,
        source: 'monobank',
    };
};

export const parseWebhookEvent = (
    body: unknown,
): { account: string; item: MonobankStatementItem } | null => {
    const event = body as MonobankWebhookEvent | null;
    const account = event?.data?.account;
    const item = event?.data?.statementItem;
    if (
        event?.type !== 'StatementItem' ||
        typeof account !== 'string' ||
        !item
    ) {
        return null;
    }
    if (typeof item.id !== 'string' || typeof item.amount !== 'number') {
        return null;
    }
    return { account, item };
};

const TWIN_WINDOW_MS = 36 * 60 * 60 * 1000;

type StoredTransaction = Pick<
    TransactionDto,
    | 'id'
    | 'transactionType'
    | 'value'
    | 'date'
    | 'cardId'
    | 'toCardId'
    | 'source'
    | 'bankId'
>;

export const isAlreadyImported = (
    transactions: StoredTransaction[],
    statementId: string,
) =>
    transactions.some(
        (item) =>
            item.id === monobankTransactionId(statementId) ||
            item.bankId === statementId,
    );

const sameSide = (
    item: StoredTransaction,
    imported: TransactionDto,
    firstCardId?: string,
) => {
    if (item.transactionType === TransactionType.TRANSFER) {
        return imported.transactionType === TransactionType.INCOME
            ? item.toCardId === imported.cardId
            : item.cardId === imported.cardId;
    }
    return (
        item.transactionType === imported.transactionType &&
        (item.cardId ?? firstCardId) === imported.cardId
    );
};

export const findRecordedTwin = (
    transactions: StoredTransaction[],
    imported: TransactionDto,
    firstCardId?: string,
) => {
    const time = new Date(imported.date).getTime();
    return transactions.find(
        (item) =>
            !item.source &&
            !item.bankId &&
            Math.abs(item.value - imported.value) < 0.005 &&
            sameSide(item, imported, firstCardId) &&
            Math.abs(new Date(item.date).getTime() - time) <= TWIN_WINDOW_MS,
    );
};

const CENT = 0.005;

export const combinationSumming = <T>(
    items: T[],
    valueOf: (item: T) => number,
    target: number,
    maxSize = 3,
): T[] | null => {
    const pool = items.slice(0, 12);
    const search = (start: number, picked: T[], sum: number): T[] | null => {
        if (picked.length >= 2 && Math.abs(sum - target) < CENT) return picked;
        if (picked.length === maxSize) return null;
        for (let index = start; index < pool.length; index += 1) {
            const next = sum + valueOf(pool[index]);
            if (next - target > CENT) continue;
            const found = search(index + 1, [...picked, pool[index]], next);
            if (found) return found;
        }
        return null;
    };
    return search(0, [], 0);
};

export const findRecordedGroup = (
    transactions: StoredTransaction[],
    imported: TransactionDto,
    firstCardId?: string,
): StoredTransaction[] | null => {
    const single = findRecordedTwin(transactions, imported, firstCardId);
    if (single) return [single];
    const time = new Date(imported.date).getTime();
    const candidates = transactions.filter(
        (item) =>
            !item.source &&
            !item.bankId &&
            item.transactionType !== TransactionType.TRANSFER &&
            item.value > 0 &&
            sameSide(item, imported, firstCardId) &&
            Math.abs(new Date(item.date).getTime() - time) <= TWIN_WINDOW_MS,
    );
    return combinationSumming(candidates, (item) => item.value, imported.value);
};

export type UnpaidBill = { id: string; amount: number; checked: boolean };

export const findUnpaidBills = <T extends UnpaidBill>(
    bills: T[],
    value: number,
): T[] | null => {
    const unpaid = bills.filter((bill) => !bill.checked && bill.amount > 0);
    const single = unpaid.find((bill) => Math.abs(bill.amount - value) < CENT);
    if (single) return [single];
    return combinationSumming(unpaid, (bill) => bill.amount, value);
};

const TRANSFER_WINDOW_MS = 15 * 60 * 1000;

export const findTransferHalf = <T extends StoredTransaction>(
    transactions: T[],
    imported: TransactionDto,
    linkedCardIds: string[],
): T[] | null => {
    const time = new Date(imported.date).getTime();
    const opposite =
        imported.transactionType === TransactionType.EXPENSE
            ? TransactionType.INCOME
            : TransactionType.EXPENSE;
    const halves = new Map<string, T[]>();
    for (const item of transactions) {
        if (
            item.source !== 'monobank' ||
            item.transactionType !== opposite ||
            item.cardId === imported.cardId ||
            !linkedCardIds.includes(item.cardId ?? '') ||
            Math.abs(new Date(item.date).getTime() - time) > TRANSFER_WINDOW_MS
        ) {
            continue;
        }
        const statementId = item.bankId ?? item.id.replace(/^mono-/, '');
        halves.set(statementId, [...(halves.get(statementId) ?? []), item]);
    }
    for (const group of halves.values()) {
        const total = group.reduce((sum, item) => sum + item.value, 0);
        if (Math.abs(total - imported.value) < CENT) return group;
    }
    return null;
};
