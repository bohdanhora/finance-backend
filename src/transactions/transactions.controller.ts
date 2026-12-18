import {
    Body,
    Controller,
    Delete,
    Get,
    Param,
    Post,
    Put,
    Req,
    UseGuards,
    Query,
    UseInterceptors,
} from '@nestjs/common';
import { LockUser, UserWriteLockInterceptor } from 'src/guards/user-write-lock';
import { TransactionsService } from './transactions.service';
import { AuthenticatedRequest } from 'src/app.controller';
import { AuthGuard } from 'src/guards/auth.guard';
import { TotalAmountDto } from './dtos/total-amount.dto';
import { NextMonthTotalAmountDto } from './dtos/next-month-total-amount.dto';
import { EssentialsArrayDto } from './dtos/essential-payments.dto';
import { TransactionDto } from './dtos/transaction.dto';
import { EssentialCheckedDto } from './dtos/essential-checked.dto';
import { RemoveEssentialDto } from './dtos/remove-essential.dto';
import { ClearEssentialsDto } from './dtos/clear-essentials.dto';
import { NewEssentialDto } from './dtos/add-new-essential.dto';
import { ClearAllInfoDto } from './dtos/clear-all-info';
import { SetPercentDto } from './dtos/percent';
import { DeleteTransaction } from './dtos/delete-transaction';
import { UpdateTransactionDto } from './dtos/update-transaction';
import { CurrentMonthDto } from './dtos/current-month.dto';
import { UpdateEssentialDto } from './dtos/update-essential.dto';
import {
    DeleteSavingsGoalDto,
    SavingsGoalOrderDto,
    SavingsGoalPayloadDto,
    SavingsOperationPayloadDto,
    SavingsPriceQueryDto,
} from './dtos/savings.dto';
import { ProductPriceService } from './helpers/product-price.service';
import { ChangeCurrencyDto } from './dtos/currency.dto';
import { StreakVisitDto } from './dtos/streak.dto';
import {
    ExpectedIncomePayloadDto,
    ExpectedIncomeReceivedDto,
} from './dtos/expected-income.dto';

@UseGuards(AuthGuard)
@UseInterceptors(UserWriteLockInterceptor)
@Controller('transactions')
export class TransactionsController {
    constructor(
        private readonly transactionsService: TransactionsService,
        private readonly productPriceService: ProductPriceService,
    ) {}

    @Get('all-info')
    @LockUser()
    async getAllInfo(
        @Req() req: AuthenticatedRequest,
        @Query() { currentMonth }: CurrentMonthDto,
    ) {
        return this.transactionsService.getAllInfo(req, currentMonth);
    }

    @Post('new-transaction')
    async newTransaction(
        @Body() newTransactionData: TransactionDto,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.transactionsService.newTransaction(newTransactionData, req);
    }

    @Post('set-total')
    async setTotalAmount(
        @Body() totalAmountData: TotalAmountDto,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.transactionsService.setTotalAmount(totalAmountData, req);
    }

    @Post('set-next-month-total')
    async setNextMonthTotalAmount(
        @Body() nextMonthTotalAmountData: NextMonthTotalAmountDto,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.transactionsService.setNextMonthTotalAmount(
            nextMonthTotalAmountData,
            req,
        );
    }

    @Put('currency')
    async changeCurrency(
        @Body() data: ChangeCurrencyDto,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.transactionsService.changeCurrency(data, req);
    }

    @Put('set-essential-payments')
    async setEssentalPayments(
        @Body() essentialPaymentsData: EssentialsArrayDto,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.transactionsService.setEssentalPayments(
            essentialPaymentsData,
            req,
        );
    }

    @Put('set-checked-essential-payments')
    async setCheckedEssentalPayments(
        @Body() checkedEssentialPaymentsData: EssentialCheckedDto,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.transactionsService.setCheckedEssentalPayments(
            checkedEssentialPaymentsData,
            req,
        );
    }

    @Put('remove-essential')
    async removeEssential(
        @Body() removeEssentialData: RemoveEssentialDto,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.transactionsService.removeEssential(
            removeEssentialData,
            req,
        );
    }

    @Put('clear-essentials')
    async clearEssentials(
        @Body() data: ClearEssentialsDto,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.transactionsService.clearEssentials(data, req);
    }

    @Post('new-essential')
    async addNewEssential(
        @Body() newEssentialData: NewEssentialDto,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.transactionsService.addNewEssential(newEssentialData, req);
    }

    @Put('update-essential')
    async updateEssential(
        @Body() updateEssentialData: UpdateEssentialDto,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.transactionsService.updateEssential(
            updateEssentialData,
            req,
        );
    }

    @Post('expected-incomes')
    async addExpectedIncome(
        @Body() data: ExpectedIncomePayloadDto,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.transactionsService.addExpectedIncome(data, req);
    }

    @Put('expected-incomes')
    async updateExpectedIncome(
        @Body() data: ExpectedIncomePayloadDto,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.transactionsService.updateExpectedIncome(data, req);
    }

    @Put('expected-incomes/received')
    async setExpectedIncomeReceived(
        @Body() data: ExpectedIncomeReceivedDto,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.transactionsService.setExpectedIncomeReceived(data, req);
    }

    @Delete('expected-incomes')
    async clearExpectedIncomes(@Req() req: AuthenticatedRequest) {
        return this.transactionsService.clearExpectedIncomes(req);
    }

    @Delete('expected-incomes/:id')
    async removeExpectedIncome(
        @Param('id') id: string,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.transactionsService.removeExpectedIncome(id, req);
    }

    @Post('savings/goals')
    async addSavingsGoal(
        @Body() data: SavingsGoalPayloadDto,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.transactionsService.addSavingsGoal(data, req);
    }

    @Put('savings/goals')
    async updateSavingsGoal(
        @Body() data: SavingsGoalPayloadDto,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.transactionsService.updateSavingsGoal(data, req);
    }

    @Put('savings/goals/order')
    async reorderSavingsGoals(
        @Body() data: SavingsGoalOrderDto,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.transactionsService.reorderSavingsGoals(data, req);
    }

    @Delete('savings/goals/:id')
    async deleteSavingsGoal(
        @Param('id') id: string,
        @Body() data: DeleteSavingsGoalDto,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.transactionsService.deleteSavingsGoal(id, req, data);
    }

    @Get('savings/price')
    async getSavingsGoalPrice(@Query() { url }: SavingsPriceQueryDto) {
        return this.productPriceService.getPrice(url);
    }

    @Post('savings/operations')
    async addSavingsOperation(
        @Body() data: SavingsOperationPayloadDto,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.transactionsService.addSavingsOperation(data, req);
    }

    @Delete('savings/closed-goals/:id')
    async deleteClosedGoal(
        @Param('id') id: string,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.transactionsService.deleteClosedGoal(id, req);
    }

    @Post('savings/closed-goals/:id/restore')
    async restoreClosedGoal(
        @Param('id') id: string,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.transactionsService.restoreClosedGoal(id, req);
    }

    @Delete('savings/operations/:id')
    async deleteSavingsOperation(
        @Param('id') id: string,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.transactionsService.deleteSavingsOperation(id, req);
    }

    @Post('streak/visit')
    async recordStreakVisit(
        @Body() data: StreakVisitDto,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.transactionsService.recordStreakVisit(data, req);
    }

    @Post('clear-all')
    async clearAllInfo(
        @Body() clearAllInfoData: ClearAllInfoDto,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.transactionsService.clearAllInfo(clearAllInfoData, req);
    }

    @Post('percent')
    async setPercent(
        @Body() percent: SetPercentDto,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.transactionsService.setPercent(percent, req);
    }

    @Post('delete-transaction')
    async deleteTransaction(
        @Body() transactionId: DeleteTransaction,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.transactionsService.deleteTransaction(transactionId, req);
    }

    @Post('restore-transaction')
    async restoreTransaction(
        @Body() data: DeleteTransaction,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.transactionsService.restoreTransaction(data, req);
    }

    @Put('update-transaction')
    async updateTransaction(
        @Body() updateTransactionData: UpdateTransactionDto,
        @Req() req: AuthenticatedRequest,
    ) {
        return this.transactionsService.updateTransaction(
            updateTransactionData,
            req,
        );
    }
}
