import 'dotenv/config';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import * as argon2 from 'argon2';
import postgres from '@prisma/orm-postgres/runtime';
import contractJson from '../src/prisma/contract.json' with { type: 'json' };
import { contractFromJson } from '@prisma/orm-postgres/static';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required.');
const parsedUrl = new URL(databaseUrl);
if (!['postgres:', 'postgresql:'].includes(parsedUrl.protocol)) throw new Error('DATABASE_URL must use PostgreSQL.');

const terminal = createInterface({ input: stdin, output: stdout });
const ask = (label) => terminal.question(label);
const db = postgres({ contract: contractFromJson(contractJson) });

try {
  const confirmation = await ask(
    `Create the first Admin account in ${decodeURIComponent(parsedUrl.pathname.slice(1))} at ${parsedUrl.host}? Type CREATE ADMIN to continue: `,
  );
  if (confirmation !== 'CREATE ADMIN') throw new Error('Confirmation did not match. No account was created.');

  await db.connect({ url: databaseUrl });
  const existingAdmins = await db.orm.public.User.where({ role: 'ADMIN' }).all();
  if (existingAdmins.length) throw new Error('An Admin already exists. No account was created.');

  const email = (await ask('Admin email: ')).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)) throw new Error('Enter a valid email address.');
  const firstName = (await ask('First name: ')).trim();
  const lastName = (await ask('Last name: ')).trim();
  const password = await ask('Initial password (input is visible): ');
  if (password.length < 12) throw new Error('Use an initial password of at least 12 characters.');

  const passwordHash = await argon2.hash(password);
  await db.orm.public.User.create({ email, passwordHash, firstName, lastName, role: 'ADMIN', isActive: true });
  console.log('First Admin created. Sign in and store the credentials in your password manager.');
} finally {
  terminal.close();
  await db.close();
}

