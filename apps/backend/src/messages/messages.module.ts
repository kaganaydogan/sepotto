import { Module } from '@nestjs/common';
import { MessagesController } from './messages.controller.js';
import { MessagesService } from './messages.service.js';

// Karar #88 · Mesajlar (konuşma listesi, yazışma, okundu bilgisi, engelleme, kişiye özel silme)
@Module({
  controllers: [MessagesController],
  providers: [MessagesService],
})
export class MessagesModule {}
