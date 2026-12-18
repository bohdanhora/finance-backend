import { Type } from 'class-transformer';
import {
    ArrayMaxSize,
    IsArray,
    IsInt,
    IsOptional,
    IsString,
    MaxLength,
    Min,
    ValidateNested,
} from 'class-validator';

export class MonobankLinkDto {
    @IsString()
    @MaxLength(100)
    accountId: string;

    @IsString()
    @MaxLength(100)
    cardId: string;

    @IsInt()
    currencyCode: number;

    @IsInt()
    balance: number;

    @IsInt()
    @Min(0)
    creditLimit: number;
}

export class MonobankLinksDto {
    @IsArray()
    @ArrayMaxSize(20)
    @ValidateNested({ each: true })
    @Type(() => MonobankLinkDto)
    links: MonobankLinkDto[];
}

export class MonobankStatementItemDto {
    @IsString()
    @MaxLength(100)
    id: string;

    @IsInt()
    time: number;

    @IsOptional()
    @IsString()
    @MaxLength(500)
    description?: string;

    @IsOptional()
    @IsString()
    @MaxLength(500)
    comment?: string;

    @IsOptional()
    @IsInt()
    mcc?: number;

    @IsInt()
    amount: number;

    @IsInt()
    balance: number;
}

export class MonobankImportDto {
    @IsString()
    @MaxLength(100)
    accountId: string;

    @IsArray()
    @ArrayMaxSize(100)
    @ValidateNested({ each: true })
    @Type(() => MonobankStatementItemDto)
    items: MonobankStatementItemDto[];

    @IsInt()
    balance: number;
}
