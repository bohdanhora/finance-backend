import { Type } from 'class-transformer';
import {
    IsBoolean,
    IsIn,
    IsOptional,
    IsString,
    IsUrl,
    Matches,
    MaxLength,
    ValidateNested,
} from 'class-validator';

class PushKeysDto {
    @IsString()
    @MaxLength(200)
    p256dh: string;

    @IsString()
    @MaxLength(100)
    auth: string;
}

export class PushSubscribeDto {
    @IsUrl({ protocols: ['https'], require_tld: true })
    @MaxLength(1000)
    endpoint: string;

    @ValidateNested()
    @Type(() => PushKeysDto)
    keys: PushKeysDto;

    @IsString()
    @MaxLength(64)
    timeZone: string;

    @IsIn(['ru', 'ua', 'en'])
    locale: 'ru' | 'ua' | 'en';
}

export class PushUnsubscribeDto {
    @IsString()
    @MaxLength(1000)
    endpoint: string;
}

export class NotificationSettingsDto {
    @IsOptional()
    @IsBoolean()
    evening?: boolean;

    @IsOptional()
    @IsBoolean()
    streak?: boolean;

    @IsOptional()
    @Matches(/^([01]\d|2[0-3]):(00|30)$/)
    time?: string;
}
