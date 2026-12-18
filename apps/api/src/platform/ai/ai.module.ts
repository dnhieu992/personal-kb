import { Global, Module } from '@nestjs/common';
import { AiCreditController } from './ai-credit.controller';
import { AiGateway } from './ai.gateway';

@Global()
@Module({ providers: [AiGateway], exports: [AiGateway], controllers: [AiCreditController] })
export class AiModule {}
