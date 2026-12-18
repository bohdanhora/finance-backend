import {
    BadRequestException,
    Injectable,
    Logger,
    ServiceUnavailableException,
    UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { randomBytes } from 'crypto';
import { Model, Types } from 'mongoose';
import { AuthenticatedRequest } from 'src/app.controller';
import { userWriteQueue } from 'src/guards/user-write-lock';
import { MonobankLinksDto } from './dtos/monobank-sync.dto';
import { CalculationService } from './helpers/calculation.service';
import {
    buildCardsMigration,
    CardRecord,
    plainCards,
    sumCards,
} from './helpers/cards';
import {
    CURRENCY_NUMERIC,
    findRecordedTwin,
    importedTransactionOf,
    isAlreadyImported,
    linkedCardBalance,
    MonobankLink,
    parseWebhookEvent,
} from './helpers/monobank-sync';
import { decryptSecret, deriveEncryptionKey } from './helpers/secret-cipher';
import { AllTransactionsInfo } from './schemas/all-info.schema';

const MONOBANK_API = 'https://api.monobank.ua/personal';

@Injectable()
export class MonobankSyncService {
    private readonly logger = new Logger(MonobankSyncService.name);
    private readonly key: Buffer | null;
    private readonly backendUrl: string;

    constructor(
        @InjectModel(AllTransactionsInfo.name)
        private readonly model: Model<AllTransactionsInfo>,
        private readonly calculation: CalculationService,
        config: ConfigService,
    ) {
        const secret = config.get<string>('connections.secret');
        this.key = secret ? deriveEncryptionKey(secret) : null;
        this.backendUrl = (config.get<string>('app.backendUrl') || '').replace(
            /\/$/,
            '',
        );
    }

    private userIdOf(req: AuthenticatedRequest) {
        if (!req.userId) throw new UnauthorizedException('User ID not found');
        if (!Types.ObjectId.isValid(req.userId)) {
            throw new BadRequestException('Invalid userId format');
        }
        return req.userId;
    }

    private cardsOf(userData: AllTransactionsInfo): CardRecord[] {
        const migration = buildCardsMigration(userData);
        if (migration) {
            userData.cards = migration.cards;
            if (migration.transactions) {
                userData.transactions = migration.transactions;
            }
        }
        return plainCards(userData.cards);
    }

    private async registerWebhook(token: string, url: string) {
        const response = await fetch(`${MONOBANK_API}/webhook`, {
            method: 'POST',
            headers: { 'X-Token': token, 'Content-Type': 'application/json' },
            body: JSON.stringify({ webHookUrl: url }),
        });
        if (response.status === 429) {
            throw new BadRequestException(
                'Monobank allows one request a minute. Try again in a minute',
            );
        }
        if (!response.ok) {
            throw new BadRequestException(
                `Monobank did not accept the webhook (${response.status})`,
            );
        }
    }

    async getLinks(req: AuthenticatedRequest) {
        const userData = await this.model
            .findOne({ userId: this.userIdOf(req) })
            .select('+monobankWebhook monobankLinks');
        return {
            links: (userData?.monobankLinks || []).map(
                ({ accountId, cardId }) => ({
                    accountId,
                    cardId,
                }),
            ),
            active: Boolean(userData?.monobankWebhook?.url),
            available: Boolean(this.backendUrl && this.key),
        };
    }

    async setLinks({ links }: MonobankLinksDto, req: AuthenticatedRequest) {
        const userId = this.userIdOf(req);
        if (!this.backendUrl || !this.key) {
            throw new ServiceUnavailableException(
                'Bank sync is not set up on the server',
            );
        }
        const userData = await this.model
            .findOne({ userId })
            .select('+monobankToken +monobankWebhook');
        if (!userData) throw new BadRequestException('User data not found');

        const token = userData.monobankToken
            ? decryptSecret(userData.monobankToken, this.key)
            : null;
        if (!token) throw new BadRequestException('Connect Monobank first');

        const mainCode = CURRENCY_NUMERIC[userData.currency ?? 'uah'] ?? 980;
        const cards = this.cardsOf(userData);
        const cardIds = new Set(cards.map((card) => card.id));
        const unique = new Map<string, (typeof links)[number]>();
        for (const link of links) {
            if (!cardIds.has(link.cardId)) {
                throw new BadRequestException('Card not found');
            }
            if (link.currencyCode !== mainCode) {
                throw new BadRequestException(
                    'Only accounts in the main currency can be synced',
                );
            }
            unique.set(link.accountId, link);
        }
        const linkedCards = [...unique.values()].map((link) => link.cardId);
        if (new Set(linkedCards).size !== linkedCards.length) {
            throw new BadRequestException(
                'Each card can follow only one Monobank account',
            );
        }

        const stored: MonobankLink[] = [...unique.values()].map((link) => ({
            accountId: link.accountId,
            cardId: link.cardId,
            creditLimit: link.creditLimit,
        }));

        let webhook = userData.monobankWebhook ?? null;
        if (stored.length) {
            const secret = webhook?.secret || randomBytes(24).toString('hex');
            const url = `${this.backendUrl}/monobank/webhook/${secret}`;
            if (webhook?.url !== url) {
                await this.registerWebhook(token, url);
            }
            webhook = {
                secret,
                url,
                registeredAt:
                    webhook?.url === url
                        ? webhook.registeredAt
                        : new Date().toISOString(),
            };
        } else if (webhook?.url) {
            await this.registerWebhook(token, '');
            webhook = null;
        }

        const updatedCards = cards.map((card) => {
            const link = [...unique.values()].find(
                (item) => item.cardId === card.id,
            );
            return link
                ? {
                      ...card,
                      balance: linkedCardBalance(
                          link.balance,
                          link.creditLimit,
                      ),
                  }
                : card;
        });

        await this.model.updateOne(
            { userId },
            {
                $set: {
                    monobankLinks: stored,
                    cards: updatedCards,
                    totalAmount: sumCards(updatedCards),
                    ...(webhook ? { monobankWebhook: webhook } : {}),
                },
                ...(webhook ? {} : { $unset: { monobankWebhook: '' } }),
            },
        );

        return {
            links: stored.map(({ accountId, cardId }) => ({
                accountId,
                cardId,
            })),
            active: Boolean(webhook),
            available: true,
            updatedCards,
            totalAmount: sumCards(updatedCards),
        };
    }

    async handleWebhook(secret: string, body: unknown) {
        const event = parseWebhookEvent(body);
        if (!event || !/^[a-f0-9]{48}$/.test(secret)) return;

        const owner = await this.model
            .findOne({ 'monobankWebhook.secret': secret })
            .select('userId');
        if (!owner) return;

        await userWriteQueue.run(owner.userId, async () => {
            const userData = await this.model.findOne({ userId: owner.userId });
            if (!userData) return;

            const link = (userData.monobankLinks || []).find(
                (item) => item.accountId === event.account,
            );
            if (!link) return;

            const transaction = importedTransactionOf(event.item, link.cardId);
            if (
                !transaction ||
                isAlreadyImported(userData.transactions, event.item.id)
            ) {
                return;
            }

            const cards = this.cardsOf(userData);
            if (!cards.some((card) => card.id === link.cardId)) return;

            const recorded = findRecordedTwin(
                userData.transactions,
                transaction,
                cards[0]?.id,
            );
            if (recorded) {
                const bankCards = cards.map((card) =>
                    card.id === link.cardId
                        ? {
                              ...card,
                              balance: linkedCardBalance(
                                  event.item.balance,
                                  link.creditLimit,
                              ),
                          }
                        : card,
                );
                userData.transactions = userData.transactions.map((item) =>
                    item.id === recorded.id
                        ? { ...item, bankId: event.item.id }
                        : item,
                );
                userData.cards = bankCards;
                userData.totalAmount = sumCards(bankCards);
                await userData.save();
                return;
            }

            const updatedCards = cards.map((card) =>
                card.id === link.cardId
                    ? {
                          ...card,
                          balance: linkedCardBalance(
                              event.item.balance,
                              link.creditLimit,
                          ),
                      }
                    : card,
            );
            const totals = this.calculation.calculateAllTotals(
                userData.totalAmount,
                userData.totalIncome,
                userData.totalSpend,
                transaction.value,
                transaction.transactionType,
            );

            userData.transactions.unshift(transaction);
            userData.cards = updatedCards;
            Object.assign(userData, totals, {
                totalAmount: sumCards(updatedCards),
            });
            await userData.save();
            this.logger.log('Imported a Monobank operation');
        });
    }
}
