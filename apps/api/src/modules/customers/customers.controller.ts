import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  type CustomerInput,
  customerSchema,
  type ListCustomers,
  listCustomersSchema,
} from '@resolveai/shared';
import { Access, type Actor, CurrentActor } from '../access/access.js';
import { CustomersService } from './customers.service.js';

@ApiTags('customers')
@ApiBearerAuth()
@Access('customers:read')
@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  list(@CurrentActor() actor: Actor, @Query({ schema: listCustomersSchema }) query: ListCustomers) {
    return this.customers.list(actor, query);
  }

  @Get(':id')
  async get(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.customers.get(actor, id) };
  }

  @Post()
  @Access('customers:manage')
  async create(
    @CurrentActor() actor: Actor,
    @Body({ schema: customerSchema }) body: CustomerInput,
  ) {
    return { data: await this.customers.create(actor, body) };
  }

  /** Replaces the whole profile, so a missing field becomes empty. */
  @Put(':id')
  @Access('customers:manage')
  @HttpCode(204)
  async update(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: customerSchema }) body: CustomerInput,
  ) {
    await this.customers.update(actor, id, body);
  }

  @Delete(':id')
  @Access('customers:delete')
  @HttpCode(204)
  async remove(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    await this.customers.remove(actor, id);
  }
}
