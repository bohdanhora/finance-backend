import {
    Body,
    Controller,
    Delete,
    Get,
    Post,
    Put,
    Req,
    UseGuards,
    UseInterceptors,
} from '@nestjs/common';
import { AuthenticatedRequest } from 'src/app.controller';
import { AuthGuard } from 'src/guards/auth.guard';
import { UserWriteLockInterceptor } from 'src/guards/user-write-lock';
import {
    NotificationSettingsDto,
    PushSubscribeDto,
    PushUnsubscribeDto,
} from './notifications.dto';
import { NotificationsService } from './notifications.service';

@UseGuards(AuthGuard)
@UseInterceptors(UserWriteLockInterceptor)
@Controller('transactions/notifications')
export class NotificationsController {
    constructor(private readonly notifications: NotificationsService) {}

    @Get()
    get(@Req() req: AuthenticatedRequest) {
        return this.notifications.get(req);
    }

    @Post('subscribe')
    subscribe(
        @Body() data: PushSubscribeDto,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.notifications.subscribe(data, req);
    }

    @Delete('subscribe')
    unsubscribe(
        @Body() data: PushUnsubscribeDto,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.notifications.unsubscribe(data, req);
    }

    @Put('settings')
    update(
        @Body() data: NotificationSettingsDto,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.notifications.updateSettings(data, req);
    }

    @Post('test')
    test(@Req() req: AuthenticatedRequest) {
        return this.notifications.test(req);
    }
}
