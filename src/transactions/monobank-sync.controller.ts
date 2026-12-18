import {
    Body,
    Controller,
    Get,
    HttpCode,
    Param,
    Post,
    Put,
    Req,
    UseGuards,
    UseInterceptors,
} from '@nestjs/common';
import { AuthenticatedRequest } from 'src/app.controller';
import { AuthGuard } from 'src/guards/auth.guard';
import { UserWriteLockInterceptor } from 'src/guards/user-write-lock';
import { MonobankImportDto, MonobankLinksDto } from './dtos/monobank-sync.dto';
import { MonobankSyncService } from './monobank-sync.service';

@UseGuards(AuthGuard)
@UseInterceptors(UserWriteLockInterceptor)
@Controller('transactions/monobank')
export class MonobankLinksController {
    constructor(private readonly sync: MonobankSyncService) {}

    @Get('links')
    getLinks(@Req() req: AuthenticatedRequest) {
        return this.sync.getLinks(req);
    }

    @Put('links')
    setLinks(@Body() data: MonobankLinksDto, @Req() req: AuthenticatedRequest) {
        return this.sync.setLinks(data, req);
    }

    @Post('import')
    importItems(
        @Body() data: MonobankImportDto,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.sync.importItems(data, req);
    }
}

@Controller('monobank/webhook')
export class MonobankWebhookController {
    constructor(private readonly sync: MonobankSyncService) {}

    @Get(':secret')
    @HttpCode(200)
    verify() {
        return 'ok';
    }

    @Post(':secret')
    @HttpCode(200)
    async receive(@Param('secret') secret: string, @Body() body: unknown) {
        await this.sync.handleWebhook(secret, body);
        return 'ok';
    }
}
