import {
    IsDateString,
    IsEnum,
    IsNumber,
    IsOptional,
    IsString,
    Min,
    ValidateIf,
} from 'class-validator';
import { TransactionType } from './transaction.dto';
import { SavingsCurrency, SavingsStorage } from './savings.dto';
import { IsNotFutureDate } from './not-future-date';

export class UpdateTransactionDto {
    @IsString()
    transactionId: string;
    @IsNumber()
    @Min(0.01)
    value: number;
    @IsEnum(TransactionType)
    transactionType: TransactionType;
    @IsString()
    description: string;
    @IsDateString()
    @IsNotFutureDate()
    date: Date;
    @IsString()
    categorie: string;

    @IsOptional()
    @IsString()
    cardId?: string;

    @ValidateIf(
        (transaction: UpdateTransactionDto) =>
            transaction.transactionType === TransactionType.EXPENSE &&
            transaction.categorie === 'savings',
    )
    @IsEnum(SavingsStorage)
    savingsStorage?: SavingsStorage;

    @ValidateIf(
        (transaction: UpdateTransactionDto) =>
            transaction.transactionType === TransactionType.EXPENSE &&
            transaction.categorie === 'savings',
    )
    @IsEnum(SavingsCurrency)
    savingsCurrency?: SavingsCurrency;

    /** Amount added to savings, in savingsCurrency, when it differs from the balance currency. */
    @IsOptional()
    @IsNumber()
    @Min(0.01)
    savingsAmount?: number;
}
