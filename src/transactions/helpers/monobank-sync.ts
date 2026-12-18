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
    } as TransactionDto;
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
