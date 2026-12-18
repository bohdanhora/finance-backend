import { Module } from '@nestjs/common';
import { TransactionsService } from './transactions.service';
import { TransactionsController } from './transactions.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { User, UserSchema } from 'src/auth/schemas/user.schema';
import {
    AllTransactionsInfo,
    AllTransactionsInfoSchema,
} from './schemas/all-info.schema';
import { CalculationService } from './helpers/calculation.service';
import { ProductPriceService } from './helpers/product-price.service';
import { ConnectionsController } from './connections.controller';
import { ConnectionsService } from './connections.service';
import { CardsController } from './cards.controller';
import { CardsService } from './cards.service';
import { PetController } from './pet.controller';
import { PetService } from './pet.service';
import { NotificationsController } from 'src/notifications/notifications.controller';
import {
    MonobankLinksController,
    MonobankWebhookController,
} from './monobank-sync.controller';
import { MonobankSyncService } from './monobank-sync.service';
import { NotificationsService } from 'src/notifications/notifications.service';

@Module({
    imports: [
        MongooseModule.forFeature([
            {
                name: User.name,
                schema: UserSchema,
            },
            {
                name: AllTransactionsInfo.name,
                schema: AllTransactionsInfoSchema,
            },
        ]),
    ],
    controllers: [
        ConnectionsController,
        CardsController,
        PetController,
        NotificationsController,
        MonobankLinksController,
        MonobankWebhookController,
        TransactionsController,
    ],
    providers: [
        TransactionsService,
        ConnectionsService,
        CardsService,
        PetService,
        NotificationsService,
        MonobankSyncService,
        CalculationService,
        ProductPriceService,
    ],
})
export class TransactionsModule {}
