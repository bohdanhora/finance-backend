import {
    BadRequestException,
    Injectable,
    UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { v4 as uuidv4 } from 'uuid';
import { AuthenticatedRequest } from 'src/app.controller';
import { AllTransactionsInfo } from './schemas/all-info.schema';
import {
    CardOrderDto,
    CardTransferDto,
    CreateCardDto,
    UpdateCardDto,
} from './dtos/cards.dto';
import { TransactionDto, TransactionType } from './dtos/transaction.dto';
import {
    CardRecord,
    buildCardsMigration,
    changeCardBalance,
    createCard,
    creditLimitOf,
    ensureCardFunds,
    ensureWithinCreditLimit,
    findCard,
    plainCards,
    sumCards,
} from './helpers/cards';
import { roundCurrency } from './helpers/currency-conversion';

export const MAX_CARDS = 12;
const TRANSFER_CATEGORY = 'transfer';

type PlainDocument<T> = T & { toObject?: () => T };

const toPlain = <T>(item: T): T =>
    (item as PlainDocument<T>).toObject?.() ?? item;

const BANK_HALF_WINDOW_MS = 36 * 60 * 60 * 1000;

@Injectable()
export class CardsService {
    constructor(
        @InjectModel(AllTransactionsInfo.name)
        private AllTransactionsInfoModel: Model<AllTransactionsInfo>,
    ) {}

    private async load(req: AuthenticatedRequest) {
        if (!req.userId) {
            throw new UnauthorizedException('User not authenticated');
        }

        const userData = await this.AllTransactionsInfoModel.findOne({
            userId: req.userId,
        });

        if (!userData) {
            throw new BadRequestException('User data not found');
        }

        const migration = buildCardsMigration(userData);
        const cards = migration?.cards ?? plainCards(userData.cards);
        const transactions = (
            migration?.transactions ??
            userData.transactions ??
            []
        ).map((transaction) => toPlain(transaction));

        const linkedCardIds = new Set(
            (userData.monobankLinks || []).map((link) => link.cardId),
        );
        const referencedIds = new Set(
            [
                ...(userData.essentialsArray || []).map(
                    (bill) => bill.paymentTransactionId,
                ),
                ...(userData.expectedIncomes || []).map(
                    (income) => income.transactionId,
                ),
            ].filter(Boolean),
        );

        return {
            userId: req.userId,
            cards,
            transactions,
            linkedCardIds,
            referencedIds,
        };
    }

    private findBankHalf(
        transactions: TransactionDto[],
        referencedIds: Set<string | undefined>,
        cardId: string,
        type: TransactionType,
        amount: number,
        date: Date,
    ) {
        return transactions.find(
            (transaction) =>
                (transaction.source === 'monobank' || transaction.bankId) &&
                transaction.transactionType === type &&
                transaction.cardId === cardId &&
                !transaction.essential &&
                !referencedIds.has(transaction.id) &&
                Math.abs(transaction.value - amount) < 0.005 &&
                Math.abs(
                    new Date(transaction.date).getTime() - date.getTime(),
                ) <= BANK_HALF_WINDOW_MS,
        );
    }

    private async save(
        userId: string,
        cards: CardRecord[],
        transactions: TransactionDto[],
    ) {
        const totalAmount = sumCards(cards);

        await this.AllTransactionsInfoModel.updateOne(
            { userId },
            { $set: { cards, transactions, totalAmount } },
        );

        return {
            updatedCards: cards,
            updatedTransactions: transactions,
            totalAmount,
        };
    }

    async createCard(
        { name, skin, balance, creditLimit, cover, personal }: CreateCardDto,
        req: AuthenticatedRequest,
    ) {
        const { userId, cards, transactions } = await this.load(req);

        if (cards.length >= MAX_CARDS) {
            throw new BadRequestException(
                `You can keep up to ${MAX_CARDS} cards`,
            );
        }

        ensureWithinCreditLimit(balance ?? 0, creditLimit ?? 0);

        const card = createCard({
            name,
            skin,
            balance,
            creditLimit,
            cover,
            personal,
        });

        return {
            message: 'Card added',
            card,
            ...(await this.save(userId, [...cards, card], transactions)),
        };
    }

    async updateCard(
        { id, name, skin, creditLimit, cover, personal }: UpdateCardDto,
        req: AuthenticatedRequest,
    ) {
        const { userId, cards, transactions } = await this.load(req);
        const current = findCard(cards, id);

        if (creditLimit !== undefined) {
            ensureWithinCreditLimit(current.balance, creditLimit);
        }

        const updatedCards = cards.map((card) => {
            if (card.id !== id) return card;

            const {
                cover: previousCover,
                personal: wasPersonal,
                ...rest
            } = card;
            const nextCover = cover === undefined ? previousCover : cover;
            const nextPersonal =
                personal === undefined ? wasPersonal : personal;

            return {
                ...rest,
                ...(name !== undefined ? { name: name.trim() } : {}),
                ...(skin ? { skin } : {}),
                ...(creditLimit !== undefined
                    ? { creditLimit: roundCurrency(creditLimit) }
                    : {}),
                ...(nextCover ? { cover: nextCover } : {}),
                ...(nextPersonal ? { personal: true } : {}),
            };
        });

        return {
            message: 'Card updated',
            ...(await this.save(userId, updatedCards, transactions)),
        };
    }

    async reorderCards({ ids }: CardOrderDto, req: AuthenticatedRequest) {
        const { userId, cards, transactions } = await this.load(req);
        const unique = new Set(ids);

        if (
            unique.size !== cards.length ||
            ids.length !== cards.length ||
            cards.some((card) => !unique.has(card.id))
        ) {
            throw new BadRequestException('The card order does not match');
        }

        const reordered = ids.map((id) => findCard(cards, id));

        return {
            message: 'Cards reordered',
            ...(await this.save(userId, reordered, transactions)),
        };
    }

    async deleteCard(id: string, moveTo: string, req: AuthenticatedRequest) {
        const { userId, cards, transactions } = await this.load(req);
        const card = findCard(cards, id);
        const target = findCard(cards, moveTo);

        if (card.id === target.id) {
            throw new BadRequestException(
                'Choose another card to keep the money and history',
            );
        }

        ensureWithinCreditLimit(
            target.balance + card.balance,
            creditLimitOf(target),
        );

        const updatedCards = changeCardBalance(
            cards.filter((item) => item.id !== card.id),
            target.id,
            card.balance,
        );
        const updatedTransactions = transactions
            .map((transaction) => ({
                ...transaction,
                ...(transaction.cardId === card.id
                    ? { cardId: target.id }
                    : {}),
                ...(transaction.toCardId === card.id
                    ? { toCardId: target.id }
                    : {}),
            }))
            .filter(
                (transaction) =>
                    transaction.transactionType !== TransactionType.TRANSFER ||
                    transaction.cardId !== transaction.toCardId,
            );

        await this.AllTransactionsInfoModel.updateOne(
            { userId },
            { $pull: { monobankLinks: { cardId: card.id } } },
        );

        return {
            message: 'Card deleted',
            ...(await this.save(userId, updatedCards, updatedTransactions)),
        };
    }

    async transfer(
        { fromCardId, toCardId, amount, date, description }: CardTransferDto,
        req: AuthenticatedRequest,
    ) {
        const { userId, cards, transactions, linkedCardIds, referencedIds } =
            await this.load(req);
        const source = findCard(cards, fromCardId);
        const destination = findCard(cards, toCardId);

        if (source.id === destination.id) {
            throw new BadRequestException('Choose two different cards');
        }

        const when = date ? new Date(date) : new Date();
        const bankExpense = linkedCardIds.has(source.id)
            ? this.findBankHalf(
                  transactions,
                  referencedIds,
                  source.id,
                  TransactionType.EXPENSE,
                  amount,
                  when,
              )
            : undefined;
        const bankIncome =
            !bankExpense && linkedCardIds.has(destination.id)
                ? this.findBankHalf(
                      transactions,
                      referencedIds,
                      destination.id,
                      TransactionType.INCOME,
                      amount,
                      when,
                  )
                : undefined;
        const bankHalf = bankExpense ?? bankIncome;

        if (bankHalf) {
            if (bankIncome) ensureCardFunds(source, amount);
            const joined: TransactionDto = {
                ...bankHalf,
                transactionType: TransactionType.TRANSFER,
                categorie: TRANSFER_CATEGORY,
                description: description?.trim() || '',
                cardId: source.id,
                toCardId: destination.id,
            };
            const updatedCards = bankExpense
                ? changeCardBalance(cards, destination.id, amount)
                : changeCardBalance(cards, source.id, -amount);

            const totals = await this.AllTransactionsInfoModel.findOneAndUpdate(
                { userId },
                {
                    $inc: bankExpense
                        ? { totalSpend: -bankHalf.value }
                        : { totalIncome: -bankHalf.value },
                },
                { new: true, projection: { totalSpend: 1, totalIncome: 1 } },
            );

            return {
                message: 'Transfer saved',
                ...(await this.save(
                    userId,
                    updatedCards,
                    transactions.map((transaction) =>
                        transaction.id === bankHalf.id ? joined : transaction,
                    ),
                )),
                updatedTotals: {
                    totalSpend: totals?.totalSpend ?? 0,
                    totalIncome: totals?.totalIncome ?? 0,
                },
            };
        }

        ensureCardFunds(source, amount);

        const transaction: TransactionDto = {
            id: uuidv4(),
            transactionType: TransactionType.TRANSFER,
            value: amount,
            date: when,
            categorie: TRANSFER_CATEGORY,
            description: description?.trim() || '',
            cardId: source.id,
            toCardId: destination.id,
        };
        const updatedCards = changeCardBalance(
            changeCardBalance(cards, source.id, -amount),
            destination.id,
            amount,
        );

        return {
            message: 'Transfer saved',
            ...(await this.save(userId, updatedCards, [
                transaction,
                ...transactions,
            ])),
        };
    }
}
