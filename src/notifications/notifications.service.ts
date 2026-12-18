import {
    BadRequestException,
    Injectable,
    Logger,
    UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Cron } from '@nestjs/schedule';
import { Model, Types } from 'mongoose';
import * as webPush from 'web-push';
import { AuthenticatedRequest } from 'src/app.controller';
import {
    AllTransactionsInfo,
    PushSubscriptionRecord,
} from 'src/transactions/schemas/all-info.schema';
import {
    NotificationSettingsDto,
    PushSubscribeDto,
    PushUnsubscribeDto,
} from './notifications.dto';
import {
    DEFAULT_NOTIFICATION_SETTINGS,
    decideReminder,
    isTimeZone,
    NotificationSettings,
    textsFor,
} from './reminders';

const MAX_SUBSCRIPTIONS = 10;

type Payload = { title: string; body: string; url: string; tag: string };

@Injectable()
export class NotificationsService {
    private readonly logger = new Logger(NotificationsService.name);
    private readonly enabled: boolean;
    private readonly publicKey: string;
    private running = false;

    constructor(
        @InjectModel(AllTransactionsInfo.name)
        private readonly model: Model<AllTransactionsInfo>,
        config: ConfigService,
    ) {
        this.publicKey = config.get<string>('push.publicKey') ?? '';
        const privateKey = config.get<string>('push.privateKey') ?? '';
        this.enabled = Boolean(this.publicKey && privateKey);
        if (this.enabled) {
            webPush.setVapidDetails(
                config.get<string>('push.subject')!,
                this.publicKey,
                privateKey,
            );
        }
    }

    private userIdOf(req: AuthenticatedRequest) {
        if (!req.userId) throw new UnauthorizedException('User ID not found');
        if (!Types.ObjectId.isValid(req.userId)) {
            throw new BadRequestException('Invalid userId format');
        }
        return req.userId;
    }

    private settingsOf(stored?: Partial<NotificationSettings> | null) {
        const plain =
            (
                stored as
                    | (Partial<NotificationSettings> & {
                          toObject?: () => Partial<NotificationSettings>;
                      })
                    | undefined
            )?.toObject?.() ?? stored;
        return { ...DEFAULT_NOTIFICATION_SETTINGS, ...(plain || {}) };
    }

    private async load(userId: string) {
        const userData = await this.model
            .findOne({ userId })
            .select('+pushSubscriptions');
        if (!userData) throw new BadRequestException('User data not found');
        return userData;
    }

    private view(userData: AllTransactionsInfo) {
        const settings = this.settingsOf(userData.notificationSettings);
        return {
            publicKey: this.enabled ? this.publicKey : null,
            settings: {
                evening: settings.evening,
                streak: settings.streak,
                time: settings.time,
            },
            devices: (userData.pushSubscriptions || []).map(
                (item) => item.endpoint,
            ),
        };
    }

    async get(req: AuthenticatedRequest) {
        return this.view(await this.load(this.userIdOf(req)));
    }

    async subscribe(
        { endpoint, keys, timeZone, locale }: PushSubscribeDto,
        req: AuthenticatedRequest,
    ) {
        if (!this.enabled) {
            throw new BadRequestException('Notifications are not set up');
        }
        const userId = this.userIdOf(req);
        const userData = await this.load(userId);
        const subscriptions: PushSubscriptionRecord[] = [
            { endpoint, keys, createdAt: new Date().toISOString() },
            ...(userData.pushSubscriptions || []).filter(
                (item) => item.endpoint !== endpoint,
            ),
        ].slice(0, MAX_SUBSCRIPTIONS);
        const settings = {
            ...this.settingsOf(userData.notificationSettings),
            locale,
            ...(isTimeZone(timeZone) ? { timeZone } : {}),
        };

        await this.model.updateOne(
            { userId },
            {
                $set: {
                    pushSubscriptions: subscriptions,
                    notificationSettings: settings,
                },
            },
        );

        return this.view({
            ...userData.toObject(),
            pushSubscriptions: subscriptions,
            notificationSettings: settings,
        } as AllTransactionsInfo);
    }

    async unsubscribe(
        { endpoint }: PushUnsubscribeDto,
        req: AuthenticatedRequest,
    ) {
        const userId = this.userIdOf(req);
        await this.model.updateOne(
            { userId },
            { $pull: { pushSubscriptions: { endpoint } } },
        );
        return this.view(await this.load(userId));
    }

    async updateSettings(
        data: NotificationSettingsDto,
        req: AuthenticatedRequest,
    ) {
        const userId = this.userIdOf(req);
        const userData = await this.load(userId);
        const settings = {
            ...this.settingsOf(userData.notificationSettings),
            ...Object.fromEntries(
                Object.entries(data).filter(([, value]) => value !== undefined),
            ),
        };
        await this.model.updateOne(
            { userId },
            { $set: { notificationSettings: settings } },
        );
        return this.view({
            ...userData.toObject(),
            notificationSettings: settings,
        } as AllTransactionsInfo);
    }

    async test(req: AuthenticatedRequest) {
        const userData = await this.load(this.userIdOf(req));
        const texts = textsFor(
            this.settingsOf(userData.notificationSettings).locale,
        );
        const sent = await this.deliver(
            userData.userId,
            userData.pushSubscriptions || [],
            {
                title: texts.testTitle,
                body: texts.testBody,
                url: '/',
                tag: 'test',
            },
        );
        return { sent };
    }

    private async deliver(
        userId: string,
        subscriptions: PushSubscriptionRecord[],
        payload: Payload,
    ) {
        if (!this.enabled) return 0;
        const gone: string[] = [];
        let sent = 0;

        await Promise.all(
            subscriptions.map(async (subscription) => {
                try {
                    await webPush.sendNotification(
                        {
                            endpoint: subscription.endpoint,
                            keys: subscription.keys,
                        },
                        JSON.stringify(payload),
                        { TTL: 6 * 60 * 60 },
                    );
                    sent += 1;
                } catch (error) {
                    const status = (error as { statusCode?: number })
                        .statusCode;
                    if (status === 404 || status === 410) {
                        gone.push(subscription.endpoint);
                    } else {
                        this.logger.warn(
                            `Push failed with ${status ?? 'no status'}`,
                        );
                    }
                }
            }),
        );

        if (gone.length) {
            await this.model.updateOne(
                { userId },
                { $pull: { pushSubscriptions: { endpoint: { $in: gone } } } },
            );
        }
        return sent;
    }

    @Cron('0 */10 * * * *')
    async sendDueReminders(now = new Date()) {
        if (!this.enabled || this.running) return;
        this.running = true;
        try {
            const cursor = this.model
                .find({ 'pushSubscriptions.0': { $exists: true } })
                .select(
                    '+pushSubscriptions userId notificationSettings streak pet.freezes transactions.date transactions.transactionType',
                )
                .lean()
                .cursor();

            for await (const userData of cursor) {
                const settings = this.settingsOf(userData.notificationSettings);
                const reminder = decideReminder({
                    now,
                    settings,
                    transactions: userData.transactions || [],
                    streak: userData.streak ?? null,
                    freezes: Number(userData.pet?.freezes) || 0,
                });
                if (!reminder) continue;

                await this.model.updateOne(
                    { userId: userData.userId },
                    userData.notificationSettings
                        ? {
                              $set: {
                                  'notificationSettings.lastSentDay':
                                      reminder.day,
                              },
                          }
                        : {
                              $set: {
                                  notificationSettings: {
                                      ...settings,
                                      lastSentDay: reminder.day,
                                  },
                              },
                          },
                );
                await this.deliver(
                    userData.userId,
                    userData.pushSubscriptions || [],
                    {
                        title: reminder.title,
                        body: reminder.body,
                        url: reminder.url,
                        tag: reminder.kind,
                    },
                );
            }
        } catch (error) {
            this.logger.error(
                `Reminder run failed: ${error instanceof Error ? error.message : String(error)}`,
            );
        } finally {
            this.running = false;
        }
    }
}
