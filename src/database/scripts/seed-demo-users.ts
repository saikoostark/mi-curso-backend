import 'reflect-metadata';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { hashPassword } from '../../identity/password/password.util.js';
import { UserProfile } from '../../identity/users/user-profile.entity.js';
import { User } from '../../identity/users/user.entity.js';
import { buildDataSourceOptions } from '../data-source-options.js';

/**
 * Creates demo accounts for manual testing: 8 regular learners, 1 staff member
 * and 5 admins (superusers). Every account is verified, so it can log in
 * immediately. The staff account starts with a few user/group attributes —
 * enough to open the admin panel, not enough to do everything.
 *
 * The script does not boot Nest: it opens one DataSource with the two user
 * entities and writes the CSV of the credentials it created under `var/`.
 * Existing emails/usernames are skipped, so it is safe to run twice.
 *
 * Run with `npm run seed-demo-users`.
 */

/** Shared password; passes the policy (length, upper, lower, digit). */
const DEMO_PASSWORD = 'MiCurso#2026';

/** Direct grants of the demo staff account (users and groups only). */
const STAFF_ATTRIBUTES = [
  'users:read',
  'users:update',
  'groups:read',
  'groups:update',
];

interface DemoPerson {
  role: 'user' | 'staff' | 'admin';
  firstName: string;
  lastName: string;
  username: string;
  email: string;
}

const PEOPLE: DemoPerson[] = [
  { role: 'user', firstName: 'Maya', lastName: 'Hassan', username: 'learner1', email: 'learner1@micurso.test' },
  { role: 'user', firstName: 'Omar', lastName: 'Nabil', username: 'learner2', email: 'learner2@micurso.test' },
  { role: 'user', firstName: 'Lina', lastName: 'Farah', username: 'learner3', email: 'learner3@micurso.test' },
  { role: 'user', firstName: 'Yousef', lastName: 'Karim', username: 'learner4', email: 'learner4@micurso.test' },
  { role: 'user', firstName: 'Sara', lastName: 'Mansour', username: 'learner5', email: 'learner5@micurso.test' },
  { role: 'user', firstName: 'Tarek', lastName: 'Salem', username: 'learner6', email: 'learner6@micurso.test' },
  { role: 'user', firstName: 'Noor', lastName: 'Adel', username: 'learner7', email: 'learner7@micurso.test' },
  { role: 'user', firstName: 'Ziad', lastName: 'Fares', username: 'learner8', email: 'learner8@micurso.test' },
  { role: 'staff', firstName: 'Sami', lastName: 'Fahmi', username: 'staff1', email: 'staff1@micurso.test' },
  { role: 'admin', firstName: 'Amira', lastName: 'Rashid', username: 'admin1', email: 'admin1@micurso.test' },
  { role: 'admin', firstName: 'Hadi', lastName: 'Tamer', username: 'admin2', email: 'admin2@micurso.test' },
  { role: 'admin', firstName: 'Rania', lastName: 'Khalil', username: 'admin3', email: 'admin3@micurso.test' },
  { role: 'admin', firstName: 'Bassel', lastName: 'Hamdan', username: 'admin4', email: 'admin4@micurso.test' },
  { role: 'admin', firstName: 'Dalia', lastName: 'Sami', username: 'admin5', email: 'admin5@micurso.test' },
];

/** Quotes one CSV cell. */
function csvCell(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL is not set. Run with --env-file=.env.');
  }

  const dataSource = new DataSource({
    ...buildDataSourceOptions(url),
    entities: [User, UserProfile],
  });
  await dataSource.initialize();

  const users = dataSource.getRepository(User);
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const created: DemoPerson[] = [];

  try {
    for (const person of PEOPLE) {
      const taken =
        (await users.existsBy({ email: person.email })) ||
        (await users.existsBy({ username: person.username }));
      if (taken) {
        console.log(`Skipped ${person.email}: already exists.`);
        continue;
      }

      await dataSource.transaction(async (manager) => {
        const user = await manager.getRepository(User).save(
          manager.getRepository(User).create({
            email: person.email,
            username: person.username,
            passwordHash,
            emailVerifiedAt: new Date(),
            isSuperuser: person.role === 'admin',
            isStaff: person.role !== 'user',
          }),
        );
        await manager.getRepository(UserProfile).save(
          manager.getRepository(UserProfile).create({
            userId: user.id,
            firstName: person.firstName,
            lastName: person.lastName,
            phone: null,
            bio: null,
            avatarUrl: null,
          }),
        );

        if (person.role === 'staff') {
          // Raw insert: the grant table is not part of this script's entity
          // set, and `ON CONFLICT DO NOTHING` keeps re-runs idempotent.
          for (const attributeKey of STAFF_ATTRIBUTES) {
            await manager.query(
              'INSERT INTO "user_attributes" ("userId", "attributeKey") VALUES ($1, $2) ON CONFLICT DO NOTHING',
              [user.id, attributeKey],
            );
          }
        }
      });

      created.push(person);
      console.log(`Created ${person.role} ${person.username}.`);
    }
  } finally {
    await dataSource.destroy();
  }

  const csv = [
    'role,first_name,last_name,email,username,password',
    ...created.map((person) =>
      [
        person.role,
        person.firstName,
        person.lastName,
        person.email,
        person.username,
        DEMO_PASSWORD,
      ]
        .map(csvCell)
        .join(','),
    ),
  ].join('\n');

  const target = resolve(process.cwd(), 'var/demo-accounts.csv');
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, `${csv}\n`, 'utf8');
  console.log(`Wrote ${created.length} credential rows to ${target}.`);
}

await main();
