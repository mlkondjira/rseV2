import 'dotenv/config';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';

const databaseUrl = process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

async function main() {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();

  try {
    // Créer la table de suivi des migrations si nécessaire
    await client.query(`
      create table if not exists _migrations (
        name text primary key,
        applied_at timestamptz not null default now()
      );
    `);

    // Récupérer les migrations déjà exécutées
    const { rows } = await client.query('select name from _migrations');
    const applied = new Set(rows.map((r: { name: string }) => r.name));

    // Si _migrations était vide mais que les tables initiales existent déjà (ex: 001 déjà jouée)
    if (applied.size === 0) {
      const { rows: tableCheck } = await client.query(
        "select to_regclass('public.companies') as has_companies"
      );
      if (tableCheck[0]?.has_companies) {
        // Marquer 001 à 006 comme déjà appliquées
        const existing = [
          '001_initial_schema.sql',
          '002_engagement_and_storage.sql',
          '003_push_audience.sql',
          '004_audit_logs.sql',
          '005_otp.sql',
          '006_schedules.sql',
        ];
        for (const name of existing) {
          await client.query('insert into _migrations (name) values ($1) on conflict do nothing', [name]);
          applied.add(name);
        }
      }
    }

    // Réconcilier aussi les migrations appliquées par Supabase CLI ou avant la table _migrations.
    const checks = [
      { table: 'public.absences', file: '007_absences.sql' },
      { table: 'public.post_acknowledgements', file: '008_mandatory_acknowledgements.sql' },
      { table: 'public.polls', file: '009_polls.sql' },
      { table: 'public.shifts', file: '010_shift_management.sql' },
      { table: 'public.emergency_contacts', file: '011_emergency_contacts.sql' },
    ];
    for (const c of checks) {
      if (!applied.has(c.file)) {
        const { rows: tCheck } = await client.query(`select to_regclass('${c.table}') as tbl`);
        if (tCheck[0]?.tbl) {
          await client.query('insert into _migrations (name) values ($1) on conflict do nothing', [c.file]);
          applied.add(c.file);
        }
      }
    }

    // La migration 012 peut avoir été appliquée par Supabase CLI, sans entrée
    // correspondante dans le journal local du script npm.
    const departmentScopeMigration = '012_department_scope_and_atomic_swaps.sql';
    if (!applied.has(departmentScopeMigration)) {
      const { rows: functionCheck } = await client.query(
        "select to_regprocedure('public.decide_shift_swap_atomic(uuid,uuid,uuid,text,text)') as fn"
      );
      if (functionCheck[0]?.fn) {
        await client.query('insert into _migrations (name) values ($1) on conflict do nothing', [departmentScopeMigration]);
        applied.add(departmentScopeMigration);
      }
    }

    const migrationsDir = join(__dirname, '../migrations');
    const files = readdirSync(migrationsDir)
      .filter((file) => file.endsWith('.sql'))
      .sort();

    for (const file of files) {
      if (applied.has(file)) {
        console.log(`✓ [déjà appliquée] migrations/${file}`);
        continue;
      }
      console.log(`→ Exécution : migrations/${file}`);
      const sql = readFileSync(join(migrationsDir, file), 'utf-8');
      await client.query(sql);
      await client.query('insert into _migrations (name) values ($1)', [file]);
      console.log(`✓ migrations/${file} appliquée.`);
    }

    // PostgREST relit le schéma
    await client.query("NOTIFY pgrst, 'reload schema';");
    console.log('Toutes les migrations sont à jour.');
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('Erreur lors des migrations :', err);
  process.exit(1);
});
