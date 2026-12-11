import { Module } from '@nestjs/common';
import { ConsentService } from './application/consent.service.js';
import { ConsentRepository } from './data/consent.repository.js';
import { ConsentController } from './http/consent.controller.js';

@Module({
  controllers: [ConsentController],
  providers: [ConsentRepository, ConsentService],
  exports: [ConsentService],
})
export class PrivacyModule {}
