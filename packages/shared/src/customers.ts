import { z } from 'zod';
import { emailSchema, nameSchema } from './auth.js';
import { listSchema } from './organizations.js';

const tagSchema = z.string().trim().toLowerCase().min(1).max(40);

export const customerSchema = z.object({
  name: nameSchema,
  /** Optional: some customers only call. */
  email: z.union([emailSchema, z.literal('').transform(() => null), z.null()]).default(null),
  phone: z.string().trim().max(40).default(''),
  company: z.string().trim().max(100).default(''),
  tags: z
    .array(tagSchema)
    .max(20)
    .transform((tags) => [...new Set(tags)])
    .default([]),
});
export type CustomerInput = z.infer<typeof customerSchema>;

export const listCustomersSchema = listSchema.extend({ tag: tagSchema.optional() });
export type ListCustomers = z.infer<typeof listCustomersSchema>;

export interface Customer extends CustomerInput {
  id: string;
  createdAt: string;
}
