import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { EssentialItemDto } from '../dtos/essential-payments.dto';
import { TransactionDto } from '../dtos/transaction.dto';
import { SavingsCurrency } from '../dtos/savings.dto';
import {
    SavingsGoal,
    SavingsGoalSchema,
    SavingsOperation,
    SavingsOperationSchema,
} from './savings.schema';
import { Streak, StreakSchema } from './streak.schema';
import { ExpectedIncomeRecord } from '../dtos/expected-income.dto';
import { MonthSnapshot } from '../helpers/month-rollover';
import {
    AssistantPreferences,
    StatisticsPreferences,
} from '../dtos/connections.dto';
import { EncryptedSecret } from '../helpers/secret-cipher';
import { CardRecord } from '../helpers/cards';
import { PetState } from '../helpers/pet';
import { ClosedGoal } from '../helpers/closed-goal';
import { DeletedTransaction } from '../helpers/deleted-transactions';
import { MonobankLink } from '../helpers/monobank-sync';
import { NotificationSettings } from 'src/notifications/reminders';

export type PushSubscriptionRecord = {
    endpoint: string;
    keys: { p256dh: string; auth: string };
    createdAt: string;
};

@Schema()
export class AllTransactionsInfo {
    @Prop({ required: true, unique: true })
    userId: string;
    @Prop({ enum: SavingsCurrency })
    currency?: SavingsCurrency;
    @Prop({ type: [Object], default: [] })
    cards: CardRecord[];
    @Prop({ required: true })
    totalAmount: number;
    @Prop({ required: true })
    totalIncome: number;
    @Prop({ required: true })
    totalSpend: number;
    @Prop({ required: true })
    nextMonthTotalAmount: number;
    @Prop({ required: true })
    savePercent: number;
    @Prop({ required: true })
    lastProcessedMonth: string;
    @Prop({ required: true, default: [] })
    defaultEssentialsArray: EssentialItemDto[];
    @Prop({ required: true, default: [] })
    essentialsArray: EssentialItemDto[];
    @Prop({ required: true, default: [] })
    nextMonthEssentialsArray: EssentialItemDto[];
    @Prop({ default: [] })
    expectedIncomes: ExpectedIncomeRecord[];
    @Prop({ default: [] })
    monthHistory: MonthSnapshot[];
    @Prop({ required: true, default: [] })
    transactions: TransactionDto[];
    @Prop({ type: [SavingsGoalSchema], required: true, default: [] })
    savingsGoals: SavingsGoal[];
    @Prop({ type: [SavingsOperationSchema], required: true, default: [] })
    savingsOperations: SavingsOperation[];
    @Prop({ type: [Object], default: [] })
    closedGoals: ClosedGoal[];
    @Prop({ type: [Object], default: [] })
    deletedTransactions: DeletedTransaction[];
    @Prop({ type: Object })
    notificationSettings?: NotificationSettings;
    @Prop({ type: [Object], default: [], select: false })
    pushSubscriptions?: PushSubscriptionRecord[];
    @Prop({ type: [Object], default: [] })
    monobankLinks?: MonobankLink[];
    @Prop({ type: [String], default: [] })
    dismissedBankIds?: string[];
    @Prop({ type: Object, select: false })
    monobankWebhook?: { secret: string; url: string; registeredAt: string };
    @Prop({ type: StreakSchema })
    streak?: Streak;
    @Prop({ type: Object })
    pet?: PetState;
    @Prop({ type: Object })
    assistantPreferences?: AssistantPreferences;
    @Prop({ type: Object })
    statisticsPreferences?: StatisticsPreferences;
    @Prop({ type: Object, select: false })
    monobankToken?: EncryptedSecret;
}

export type AllTransactionsInfoDocument = HydratedDocument<AllTransactionsInfo>;

export const AllTransactionsInfoSchema =
    SchemaFactory.createForClass(AllTransactionsInfo);

AllTransactionsInfoSchema.set('toJSON', { versionKey: false });
AllTransactionsInfoSchema.set('toObject', { versionKey: false });
