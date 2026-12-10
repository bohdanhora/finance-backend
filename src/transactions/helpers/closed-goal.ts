import {
    PurchasePaymentSource,
    SavingsCurrency,
    SavingsGoalDto,
} from '../dtos/savings.dto';

export enum ClosedGoalStatus {
    BOUGHT = 'bought',
    DELETED = 'deleted',
}

export type ClosedGoalPayment = {
    source: PurchasePaymentSource;
    currency: SavingsCurrency;
    amount: number;
};

export type ClosedGoal = {
    id: string;
    status: ClosedGoalStatus;
    goal: SavingsGoalDto;
    date: string;
    finalPrice?: number;
    finalCurrency?: SavingsCurrency;
    payments: ClosedGoalPayment[];
};

const roundMoney = (value: number) => Math.round(value * 100) / 100;

export const groupPurchasePayments = (
    lines: Array<{
        storage: PurchasePaymentSource;
        currency: SavingsCurrency;
        amount: number;
    }>,
): ClosedGoalPayment[] => {
    const grouped = new Map<string, ClosedGoalPayment>();

    for (const line of lines) {
        const key = `${line.storage}:${line.currency}`;
        const current = grouped.get(key);
        grouped.set(key, {
            source: line.storage,
            currency: line.currency,
            amount: roundMoney((current?.amount ?? 0) + line.amount),
        });
    }

    return [...grouped.values()];
};

export const restoredGoalId = (goal: SavingsGoalDto, takenIds: string[]) =>
    takenIds.includes(goal.id)
        ? `${goal.id}-${Date.now().toString(36)}`
        : goal.id;
