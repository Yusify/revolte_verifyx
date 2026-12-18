import nextEnv from '@next/env';
import { z } from 'zod';
import { closeDb, db } from '../src/server/db';
import { bootstrap, seedDemo } from '../src/server/demo';
import { migrate } from '../src/server/migrate';

async function main() {
  nextEnv.loadEnvConfig(process.cwd());
  const command = process.argv[2];
  if (command === 'migrate') await migrate();
  else if (command === 'bootstrap') {
    const email = z.email().parse(process.env.BOOTSTRAP_EMAIL).toLowerCase();
    const password = z.string().min(12).max(128).parse(process.env.BOOTSTRAP_PASSWORD);
    if (!(await bootstrap(email, password)))
      console.log('A super admin already exists; no changes made.');
  } else if (command === 'demo') {
    await seedDemo(z.string().min(12).max(128).parse(process.env.DEMO_PASSWORD));
  } else if (command === 'prune') {
    await db().query(
      'DELETE FROM sessions WHERE expires_at <= now(); DELETE FROM rate_limits WHERE expires_at <= now()',
    );
  } else throw new Error('Unknown database command');
  console.log(`Database command completed: ${command}`);
}

main()
  .catch(() => {
    console.error(
      'Database command failed. Check required settings, database connectivity and migration state.',
    );
    process.exitCode = 1;
  })
  .finally(closeDb);
