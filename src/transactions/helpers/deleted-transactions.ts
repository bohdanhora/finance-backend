import { SavingsOperationDto } from '../dtos/savings.dto';
import { TransactionDto } from '../dtos/transaction.dto';

export const DELETED_KEEP_HOURS = 24;
export const DELETED_KEEP_COUNT = 20;

export type DeletedTransaction = {
    transaction: TransactionDto;
    savingsOperation?: SavingsOperationDto;
    deletedAt: string;
};

const plain = <T>(value: T): T =>
    (value as T & { toObject?: () => T })?.toObject?.() ?? value;

export const freshDeleted = (
    list: DeletedTransaction[] | undefined,
    now = Date.now(),
): DeletedTransaction[] =>
    (list || []).filter(
        (entry) =>
            entry?.transaction?.id &&
            now - new Date(entry.deletedAt).getTime() <=
                DELETED_KEEP_HOURS * 60 * 60 * 1000,
    );

export const stashDeleted = (
    list: DeletedTransaction[] | undefined,
    transaction: TransactionDto,
    savingsOperation: SavingsOperationDto | undefined,
    now = Date.now(),
): DeletedTransaction[] =>
    [
        {
            transaction: plain(transaction),
            ...(savingsOperation
                ? { savingsOperation: plain(savingsOperation) }
                : {}),
            deletedAt: new Date(now).toISOString(),
        },
        ...freshDeleted(list, now).filter(
            (entry) => entry.transaction.id !== transaction.id,
        ),
    ].slice(0, DELETED_KEEP_COUNT);
