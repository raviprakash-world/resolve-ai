import { Module } from '@nestjs/common';
import { Cleaner } from './cleaner.js';

@Module({ providers: [Cleaner] })
export class CleanupModule {}
