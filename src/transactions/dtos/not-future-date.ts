import { ValidateBy, ValidationOptions } from 'class-validator';

export const FUTURE_DATE_SLACK_HOURS = 36;

export const isNotFutureDate = (value: unknown, now = Date.now()): boolean => {
    if (value === undefined || value === null) return true;
    const time = new Date(value as string).getTime();
    if (Number.isNaN(time)) return true;
    return time <= now + FUTURE_DATE_SLACK_HOURS * 60 * 60 * 1000;
};

export const IsNotFutureDate = (options?: ValidationOptions) =>
    ValidateBy(
        {
            name: 'isNotFutureDate',
            validator: {
                validate: (value) => isNotFutureDate(value),
                defaultMessage: () => '$property cannot be in the future',
            },
        },
        options,
    );
