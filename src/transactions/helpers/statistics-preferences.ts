import {
    StatisticsPreferences,
    StatisticsPreferencesDto,
} from '../dtos/connections.dto';

const MAX_CATEGORIES = 100;
const MAX_CATEGORY_LENGTH = 60;
const MAX_TRANSACTIONS = 1000;
const MAX_TRANSACTION_ID_LENGTH = 100;
const MAX_LIMIT = 1_000_000_000;
const MAX_SCOPES = 50;
const MAX_SCOPE_LENGTH = 100;

const cleanCategory = (category: unknown) =>
    typeof category === 'string' ? category.trim() : '';

const isCategory = (category: string) =>
    category.length > 0 && category.length <= MAX_CATEGORY_LENGTH;

const cleanLimit = (limit: unknown) => Math.round(Number(limit) * 100) / 100;

const isLimit = (limit: number) =>
    Number.isFinite(limit) && limit > 0 && limit <= MAX_LIMIT;

const isTransactionId = (id: string) =>
    id.length > 0 && id.length <= MAX_TRANSACTION_ID_LENGTH;

export const normalizeStatisticsPreferences = ({
    hiddenCategories,
    hiddenTransactions,
    categoryLimits,
    dailyLimits,
}: StatisticsPreferencesDto): StatisticsPreferences => ({
    hiddenCategories: [...new Set((hiddenCategories || []).map(cleanCategory))]
        .filter(isCategory)
        .slice(0, MAX_CATEGORIES),
    hiddenTransactions: [
        ...new Set((hiddenTransactions || []).map(cleanCategory)),
    ]
        .filter(isTransactionId)
        .slice(0, MAX_TRANSACTIONS),
    categoryLimits: Object.fromEntries(
        Object.entries(categoryLimits || {})
            .map(([category, limit]): [string, number] => [
                cleanCategory(category),
                cleanLimit(limit),
            ])
            .filter(
                ([category, limit]) => isCategory(category) && isLimit(limit),
            )
            .slice(0, MAX_CATEGORIES),
    ),
    dailyLimits: Object.fromEntries(
        Object.entries(dailyLimits || {})
            .map(([scope, limit]): [string, number] => [
                cleanCategory(scope),
                cleanLimit(limit),
            ])
            .filter(
                ([scope, limit]) =>
                    scope.length > 0 &&
                    scope.length <= MAX_SCOPE_LENGTH &&
                    isLimit(limit),
            )
            .slice(0, MAX_SCOPES),
    ),
});
