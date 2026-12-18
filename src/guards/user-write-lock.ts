import {
    CallHandler,
    ExecutionContext,
    Injectable,
    NestInterceptor,
    SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { from, lastValueFrom, Observable } from 'rxjs';
import { AuthenticatedRequest } from 'src/app.controller';

export const USER_WRITE_LOCK = 'userWriteLock';

export const LockUser = () => SetMetadata(USER_WRITE_LOCK, true);

export class UserWriteQueue {
    private readonly tails = new Map<string, Promise<void>>();

    async run<T>(userId: string, task: () => Promise<T>): Promise<T> {
        const previous = this.tails.get(userId) ?? Promise.resolve();
        let release!: () => void;
        const done = new Promise<void>((resolve) => {
            release = resolve;
        });
        const tail = previous.then(() => done);
        this.tails.set(userId, tail);

        await previous;
        try {
            return await task();
        } finally {
            release();
            if (this.tails.get(userId) === tail) this.tails.delete(userId);
        }
    }
}

export const userWriteQueue = new UserWriteQueue();

@Injectable()
export class UserWriteLockInterceptor implements NestInterceptor {
    constructor(private readonly reflector: Reflector) {}

    intercept(
        context: ExecutionContext,
        next: CallHandler,
    ): Observable<unknown> {
        const request = context
            .switchToHttp()
            .getRequest<AuthenticatedRequest>();
        const forced = this.reflector.getAllAndOverride<boolean>(
            USER_WRITE_LOCK,
            [context.getHandler(), context.getClass()],
        );
        const locks = request.method !== 'GET' || forced;

        if (!locks || !request.userId) return next.handle();

        const userId = request.userId;
        return from(
            userWriteQueue.run(userId, () => lastValueFrom(next.handle())),
        );
    }
}
