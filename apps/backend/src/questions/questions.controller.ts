import { Body, Controller, Get, Header, HttpCode, Param, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  answerQuestionSchema,
  askQuestionSchema,
  listingNumberSchema,
  myQuestionsQuerySchema,
  type MyQuestionsPage,
  type MyQuestionsQuery,
  questionIdSchema,
  questionsQuerySchema,
  reasonRequiredSchema,
  type AnswerQuestionInput,
  type AskQuestionInput,
  type ListingQuestions,
  type OwnQuestion,
  type PublicQuestion,
  type QuestionsQuery,
} from '@sepotto/shared';
import { CurrentUser, Public, Can, type AuthUser } from '../auth/decorators.js';
import { QuestionsService } from './questions.service.js';

/**
 * Soru sorma, adres başına (IP) ek sınır: üye başına saatlik sınır serviste (`QUESTION_HOURLY_LIMIT`); bu, çok hesapla gelen
 * yağmuru keser.
 */
export const ASK_THROTTLE = { limit: 20, ttl: 15 * 60_000 };

/**
 * Karar #82 · Soru ve cevap. İlan, adreste numarasıyla anılır (İlan Detay gibi); soru kimliğiyle. Yanıtlar görüntüleyene göre
 * değişir (sorana kendi bekleyen sorusu, satıcıya bekleyenler): ara sunucular saklamasın (`private, no-cache`).
 */
@Controller()
export class QuestionsController {
  constructor(private readonly questions: QuestionsService) {}

  /** GET /my/questions?tab=all|waiting&page= — Sorularım (karar #91) */
  @Header('Cache-Control', 'private, no-store')
  @Get('my/questions')
  mine(@CurrentUser() user: AuthUser, @Query({ schema: myQuestionsQuerySchema }) query: MyQuestionsQuery): Promise<MyQuestionsPage> {
    return this.questions.mine(user, query);
  }

  /** GET /listings/1234/questions?page=1 — girişsiz de açılır */
  @Public()
  @Header('Cache-Control', 'private, no-cache')
  @Get('listings/:no/questions')
  list(
    @CurrentUser() viewer: AuthUser | undefined,
    @Param('no', { schema: listingNumberSchema }) no: number,
    @Query({ schema: questionsQuerySchema }) query: QuestionsQuery,
  ): Promise<ListingQuestions> {
    return this.questions.list(viewer, no, query.page);
  }

  /** POST /listings/1234/questions { text } — soru sorar (cevaplanana kadar yalnız soran ve satıcı görür) */
  @Throttle({ default: ASK_THROTTLE })
  @Post('listings/:no/questions')
  ask(
    @CurrentUser() user: AuthUser,
    @Param('no', { schema: listingNumberSchema }) no: number,
    @Body({ schema: askQuestionSchema }) body: AskQuestionInput,
  ): Promise<OwnQuestion> {
    return this.questions.ask(user, no, body);
  }

  /** POST /questions/:id/answer { text } — ilan sahibi cevaplar (bir kez) */
  @Post('questions/:id/answer')
  @HttpCode(200)
  answer(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: questionIdSchema }) id: string,
    @Body({ schema: answerQuestionSchema }) body: AnswerQuestionInput,
  ): Promise<PublicQuestion> {
    return this.questions.answer(user, id, body);
  }

  /** POST /questions/:id/reject — ilan sahibi cevaplanmamış soruyu yayımlamaz */
  @Post('questions/:id/reject')
  @HttpCode(204)
  async reject(@CurrentUser() user: AuthUser, @Param('id', { schema: questionIdSchema }) id: string): Promise<void> {
    await this.questions.reject(user, id);
  }

  /** POST /questions/:id/withdraw — soran cevaplanmamış sorusunu geri çeker (karar #127) */
  @Post('questions/:id/withdraw')
  @HttpCode(204)
  async withdraw(@CurrentUser() user: AuthUser, @Param('id', { schema: questionIdSchema }) id: string): Promise<void> {
    await this.questions.withdraw(user, id);
  }

  /** POST /admin/questions/:id/remove { reason } — `question.remove` yetkisi olan kaldırır (işlem geçmişine yazılır) */
  @Can('question.remove')
  @Post('admin/questions/:id/remove')
  @HttpCode(204)
  async remove(
    @CurrentUser() staff: AuthUser,
    @Param('id', { schema: questionIdSchema }) id: string,
    @Body({ schema: reasonRequiredSchema }) body: { reason: string },
  ): Promise<void> {
    await this.questions.remove(staff, id, body.reason);
  }
}
