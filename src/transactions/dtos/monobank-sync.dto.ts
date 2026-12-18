import { Type } from 'class-transformer';
import {
    ArrayMaxSize,
    IsArray,
    IsInt,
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
