import {
    BadRequestException,
    Injectable,
    Logger,
    NotFoundException,
    ServiceUnavailableException,
    UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { randomBytes } from 'crypto';
import { Model, Types } from 'mongoose';
import { AuthenticatedRequest } from 'src/app.controller';
import { userWriteQueue } from 'src/guards/user-write-lock';
import { MonobankImportDto, MonobankLinksDto } from './dtos/monobank-sync.dto';
import { TransactionDto, TransactionType } from './dtos/transaction.dto';
import { CalculationService } from './helpers/calculation.service';
import {
    buildCardsMigration,
    CardRecord,
    plainCards,
    sumCards,
} from './helpers/cards';
import {
    CURRENCY_NUMERIC,
    findRecordedGroup,
    findTransferHalf,
    findUnpaidBills,
    importedTransactionOf,
    isAlreadyImported,
    linkedCardBalance,
    MonobankLink,
    MonobankStatementItem,
    parseWebhookEvent,
} from './helpers/monobank-sync';
import { decryptSecret, deriveEncryptionKey } from './helpers/secret-cipher';
import {
    AllTransactionsInfo,
    AllTransactionsInfoDocument,
} from './schemas/all-info.schema';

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
            .select('+monobankWebhook monobankLinks dismissedBankIds');
        return {
            dismissed: userData?.dismissedBankIds || [],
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

    private expectedIncomeFor(
        userData: AllTransactionsInfoDocument,
        transaction: TransactionDto,
    ): TransactionDto {
        if (transaction.transactionType !== TransactionType.INCOME) {
            return transaction;
        }
        const receivedAt = new Date(transaction.date);
        const now = new Date();
        if (
            receivedAt.getFullYear() !== now.getFullYear() ||
            receivedAt.getMonth() !== now.getMonth()
        ) {
            return transaction;
        }
        const incomes = userData.expectedIncomes || [];
        const expected = incomes.find(
            (income) =>
                !income.received &&
                Math.abs(income.amount - transaction.value) < 0.005,
        );
        if (!expected) return transaction;

        userData.expectedIncomes = incomes.map((income) =>
            income.id === expected.id
                ? {
                      ...income,
                      received: true,
                      receivedAmount: transaction.value,
                      receivedAt: receivedAt.toISOString(),
                      transactionId: transaction.id,
                  }
                : income,
        );
        return { ...transaction, description: expected.title };
    }

    private billPayments(
        userData: AllTransactionsInfoDocument,
        transaction: TransactionDto,
        statementId: string,
    ): TransactionDto[] | null {
        if (transaction.transactionType !== TransactionType.EXPENSE) {
            return null;
        }
        const paidAt = new Date(transaction.date);
        const now = new Date();
        if (
            paidAt.getFullYear() !== now.getFullYear() ||
            paidAt.getMonth() !== now.getMonth()
        ) {
            return null;
        }
        const bills = userData.essentialsArray || [];
        const matched = findUnpaidBills(bills, transaction.value);
        if (!matched) return null;

        const payments = matched.map((bill, index): TransactionDto => ({
            ...transaction,
            id: index === 0 ? transaction.id : `${transaction.id}-${index + 1}`,
            value: bill.amount,
            categorie: bill.category || 'essentials',
            description: bill.title,
            essential: true,
            bankId: statementId,
        }));
        const paymentOf = new Map(
            matched.map((bill, index) => [bill.id, payments[index]]),
        );
        userData.essentialsArray = bills.map((bill) => {
            const payment = paymentOf.get(bill.id);
            return payment
                ? {
                      ...bill,
                      checked: true,
                      paidAmount: bill.amount,
                      paidAt: paidAt.toISOString(),
                      paymentTransactionId: payment.id,
                  }
                : bill;
        });
        return payments;
    }

    private applyItem(
        userData: AllTransactionsInfoDocument,
        link: MonobankLink,
        item: MonobankStatementItem,
    ): 'added' | 'linked' | 'skipped' {
        const transaction = importedTransactionOf(item, link.cardId);
        if (!transaction || isAlreadyImported(userData.transactions, item.id)) {
            return 'skipped';
        }

        const cards = this.cardsOf(userData);
        if (!cards.some((card) => card.id === link.cardId)) return 'skipped';

        const bankCards = cards.map((card) =>
            card.id === link.cardId
                ? {
                      ...card,
                      balance: linkedCardBalance(
                          item.balance,
                          link.creditLimit,
                      ),
                  }
                : card,
        );

        const recorded = findRecordedGroup(
            userData.transactions,
            transaction,
            cards[0]?.id,
        );
        if (recorded) {
            const ids = new Set(recorded.map((stored) => stored.id));
            userData.transactions = userData.transactions.map((stored) =>
                ids.has(stored.id) ? { ...stored, bankId: item.id } : stored,
            );
            userData.cards = bankCards;
            userData.totalAmount = sumCards(bankCards);
            return 'linked';
        }

        const counterpart = findTransferHalf(
            userData.transactions,
            transaction,
            (userData.monobankLinks || []).map((linked) => linked.cardId),
        );
        if (counterpart) {
            const halfIds = new Set(counterpart.map((half) => half.id));
            const first = counterpart[0];
            const reversed = this.calculation.calculateTotalsAfterDelete(
                userData.totalAmount,
                userData.totalIncome,
                userData.totalSpend,
                transaction.value,
                first.transactionType,
            );
            userData.expectedIncomes = (userData.expectedIncomes || []).map(
                (income) => {
                    if (
                        !income.transactionId ||
                        !halfIds.has(income.transactionId)
                    ) {
                        return income;
                    }
                    const waiting = { ...income, received: false };
                    delete waiting.receivedAmount;
                    delete waiting.receivedAt;
                    delete waiting.transactionId;
                    return waiting;
                },
            );
            userData.essentialsArray = (userData.essentialsArray || []).map(
                (bill) => {
                    if (
                        !bill.paymentTransactionId ||
                        !halfIds.has(bill.paymentTransactionId)
                    ) {
                        return bill;
                    }
                    const unpaid = { ...bill, checked: false };
                    delete unpaid.paidAmount;
                    delete unpaid.paidAt;
                    delete unpaid.paymentTransactionId;
                    return unpaid;
                },
            );
            const outgoing =
                transaction.transactionType === TransactionType.EXPENSE;
            const transfer: TransactionDto = {
                id: transaction.id,
                transactionType: TransactionType.TRANSFER,
                value: transaction.value,
                date: outgoing ? transaction.date : first.date,
                categorie: 'transfer',
                description: '',
                cardId: outgoing ? transaction.cardId : first.cardId,
                toCardId: outgoing ? first.cardId : transaction.cardId,
                source: 'monobank',
                bankId: first.bankId ?? first.id.replace(/^mono-/, ''),
            };
            userData.transactions = [
                transfer,
                ...userData.transactions.filter(
                    (stored) => !halfIds.has(stored.id),
                ),
            ].sort(
                (a, b) =>
                    new Date(b.date).getTime() - new Date(a.date).getTime(),
            );
            userData.cards = bankCards;
            Object.assign(userData, reversed, {
                totalAmount: sumCards(bankCards),
            });
            return 'added';
        }

        const totals = this.calculation.calculateAllTotals(
            userData.totalAmount,
            userData.totalIncome,
            userData.totalSpend,
            transaction.value,
            transaction.transactionType,
        );
        const added = this.billPayments(userData, transaction, item.id) ?? [
            this.expectedIncomeFor(userData, transaction),
        ];
        userData.transactions = [...added, ...userData.transactions].sort(
            (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
        );
        userData.cards = bankCards;
        Object.assign(userData, totals, { totalAmount: sumCards(bankCards) });
        return 'added';
    }

    async importItems(
        { accountId, items, balance }: MonobankImportDto,
        req: AuthenticatedRequest,
    ) {
        const userData = await this.model.findOne({
            userId: this.userIdOf(req),
        });
        if (!userData) throw new NotFoundException('User data not found');

        const link = (userData.monobankLinks || []).find(
            (item) => item.accountId === accountId,
        );
        if (!link) {
            throw new BadRequestException('This account is not linked');
        }

        let added = 0;
        let linked = 0;
        for (const item of [...items].sort((a, b) => a.time - b.time)) {
            const result = this.applyItem(userData, link, item);
            if (result === 'added') added += 1;
            if (result === 'linked') linked += 1;
        }

        const cards = this.cardsOf(userData).map((card) =>
            card.id === link.cardId
                ? {
                      ...card,
                      balance: linkedCardBalance(balance, link.creditLimit),
                  }
                : card,
        );
        userData.cards = cards;
        userData.totalAmount = sumCards(cards);
        await userData.save();

        return { added, linked };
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

            const result = this.applyItem(userData, link, event.item);
            if (result === 'skipped') return;
            await userData.save();
            if (result === 'added') {
                this.logger.log('Imported a Monobank operation');
            }
        });
    }
}
