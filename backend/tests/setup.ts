import { config } from 'dotenv';

config({ path: '.env.test' });
process.env.NODE_ENV = 'test';

// Garde-fou : ces tests écrivent et suppriment des données. Jamais sur une base distante par accident.
const url = process.env.SUPABASE_URL ?? '';
if (!/^https?:\/\/(127\.0\.0\.1|localhost)/.test(url) && process.env.ALLOW_REMOTE_TEST_DB !== 'yes') {
  throw new Error(`Tests refusés : SUPABASE_URL (${url}) n'est pas une base locale. Utilisez \`npx supabase start\`.`);
}
