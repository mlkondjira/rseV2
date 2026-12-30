import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { supabaseAdmin } from '../src/lib/supabase';
import { hashPassword } from '../src/utils/password';

/**
 * Données de démonstration : 2 entreprises (pour montrer le cloisonnement), magasins, rayons, employés, publications.
 * Usage : npm run seed   — refusé en production, sans effet si les données existent déjà.
 */
if (process.env.NODE_ENV === 'production') {
  console.error('Refusé : le seed est interdit en production.');
  process.exit(1);
}

const DEMO_PASSWORD = 'Demo-1234';

async function must<T>(label: string, q: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await q;
  if (error || data === null) throw new Error(`${label} : ${error?.message ?? 'aucune donnée'}`);
  return data;
}

async function main() {
  const { data: existing } = await supabaseAdmin.from('companies').select('id').eq('code', 'DEMO').maybeSingle();
  if (existing) {
    console.log('Les données de démonstration existent déjà (entreprise DEMO). Rien à faire.');
    return;
  }
  const hash = await hashPassword(DEMO_PASSWORD);

  // ---------------- Entreprise DEMO ----------------
  const demo = await must<{ id: string }>('company', supabaseAdmin.from('companies')
    .insert({ name: 'Supermarché Démo', code: 'DEMO' }).select('id').single());

  const stores = await must<Array<{ id: string; code: string }>>('stores', supabaseAdmin.from('stores').insert([
    { company_id: demo.id, name: 'Dakar Plateau', code: 'DKR01' },
    { company_id: demo.id, name: 'Dakar Almadies', code: 'DKR02' },
  ]).select('id, code'));
  const dkr1 = stores.find((s) => s.code === 'DKR01')!.id;
  const dkr2 = stores.find((s) => s.code === 'DKR02')!.id;
  const AUCHAN_TEAMS = [
    'Équipe Produits Frais',
    'Équipe PGC (Produits Grande Consommation)',
    'Équipe Non-Alimentaire',
    'Équipe Caisse & Relation Client',
    'Équipe Logistique, Réception & Approvisionnement',
    'Équipe Drive & E-commerce',
    'Équipe Sécurité & Prévention',
    'Équipe Administration & Support',
  ];

  const deptInserts = [
    ...AUCHAN_TEAMS.map((name) => ({ company_id: demo.id, store_id: dkr1, name })),
    ...AUCHAN_TEAMS.map((name) => ({ company_id: demo.id, store_id: dkr2, name })),
  ];

  const depts = await must<Array<{ id: string; name: string; store_id: string }>>('departments', supabaseAdmin.from('departments').insert(deptInserts).select('id, name, store_id'));
  const dept = (name: string, storeId: string = dkr1) => depts.find((d) => d.name === name && d.store_id === storeId)!.id;

  type Seed = { n: string; first: string; last: string; phone: string; role: 'hr_admin' | 'store_manager' | 'employee'; job: string; store?: string; dept?: string };
  const people: Seed[] = [
    { n: 'RH001', first: 'Aminata', last: 'Fall', phone: '+221770000001', role: 'hr_admin', job: 'Responsable RH' },
    { n: 'MGR001', first: 'Ibrahima', last: 'Sow', phone: '+221770000002', role: 'store_manager', job: 'Chef de magasin', store: dkr1 },
    { n: 'E001', first: 'Awa', last: 'Ndiaye', phone: '+221770000003', role: 'employee', job: 'Caissière', store: dkr1, dept: dept('Équipe Caisse & Relation Client', dkr1) },
    { n: 'E002', first: 'Moussa', last: 'Diop', phone: '+221770000004', role: 'employee', job: 'Rayonniste', store: dkr1, dept: dept('Équipe Produits Frais', dkr1) },
    { n: 'E003', first: 'Fatou', last: 'Ba', phone: '+221770000005', role: 'employee', job: 'Logisticienne', store: dkr2, dept: dept('Équipe Logistique, Réception & Approvisionnement', dkr2) },
  ];
  const users = await must<Array<{ id: string; employee_number: string }>>('users', supabaseAdmin.from('users').insert(
    people.map((p) => ({
      id: randomUUID(), company_id: demo.id, employee_number: p.n, first_name: p.first, last_name: p.last,
      phone: p.phone, role: p.role, job_title: p.job, store_id: p.store ?? null, department_id: p.dept ?? null,
      password_hash: hash, must_change_password: false,
    })),
  ).select('id, employee_number'));
  const uid = (n: string) => users.find((u) => u.employee_number === n)!.id;

  const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
  const posts = await must<Array<{ id: string; title: string }>>('posts', supabaseAdmin.from('posts').insert([
    {
      company_id: demo.id, author_id: uid('RH001'), scope: 'company', title: 'Bienvenue sur votre réseau interne',
      body: 'Retrouvez ici les informations officielles : plannings, notes de service, annonces.', is_pinned: true, is_urgent: false, published_at: ago(600)
    },
    {
      company_id: demo.id, author_id: uid('RH001'), scope: 'company', title: 'Changement d’horaires ce week-end', is_pinned: false, is_urgent: true,
      body: 'Ouverture exceptionnelle à 7 h samedi pour la livraison. Merci de confirmer votre présence à votre responsable.', published_at: ago(60)
    },
    {
      company_id: demo.id, author_id: uid('MGR001'), scope: 'store', store_id: dkr1, title: 'Planning de la semaine',
      body: 'Le planning de la semaine est disponible auprès de votre chef d’équipe.', is_pinned: false, is_urgent: false, published_at: ago(30)
    },
    {
      company_id: demo.id, author_id: uid('MGR001'), scope: 'team', store_id: dkr1, department_id: dept('Équipe Caisse & Relation Client', dkr1), title: 'Caisses : nouvelle procédure',
      body: 'Nouvelle procédure de clôture de caisse à partir de lundi.', is_pinned: false, is_urgent: false, published_at: ago(10)
    },
  ]).select('id, title'));

  // ---------------- Entreprise AUTRE : sert à vérifier à la main que rien ne fuit ----------------
  const other = await must<{ id: string }>('company', supabaseAdmin.from('companies')
    .insert({ name: 'Autre Entreprise', code: 'AUTRE' }).select('id').single());
  const otherStore = await must<{ id: string }>('store', supabaseAdmin.from('stores')
    .insert({ company_id: other.id, name: 'Magasin Autre', code: 'AUT01' }).select('id').single());
  const otherHr = await must<{ id: string }>('user', supabaseAdmin.from('users').insert({
    company_id: other.id, employee_number: 'RH001', first_name: 'Autre', last_name: 'Admin', phone: '+221780000001',
    role: 'hr_admin', password_hash: hash, must_change_password: false,
  }).select('id').single());
  await supabaseAdmin.from('users').insert({
    company_id: other.id, employee_number: 'E001', first_name: 'Autre', last_name: 'Employé', phone: '+221780000002',
    role: 'employee', store_id: otherStore.id, password_hash: hash, must_change_password: false,
  });
  await supabaseAdmin.from('posts').insert({
    company_id: other.id, author_id: otherHr.id, scope: 'company', title: 'Annonce de l’autre entreprise',
    body: 'Cette publication ne doit JAMAIS apparaître chez DEMO.', is_pinned: false, is_urgent: false, published_at: ago(5),
  });

  console.log(`\nDonnées créées : ${posts.length} publications chez DEMO.\nMot de passe de tous les comptes : ${DEMO_PASSWORD}\n`);
  console.table([
    ...people.map((p) => ({ code: 'DEMO', matricule: p.n, rôle: p.role, nom: `${p.first} ${p.last}`, téléphone: p.phone })),
    { code: 'AUTRE', matricule: 'RH001', rôle: 'hr_admin', nom: 'Autre Admin', téléphone: '+221780000001' },
    { code: 'AUTRE', matricule: 'E001', rôle: 'employee', nom: 'Autre Employé', téléphone: '+221780000002' },
  ]);
  console.log('Essai de cloisonnement : connectez-vous en DEMO / E001 : vous ne verrez jamais "Annonce de l’autre entreprise".\n');
}

main().catch((e) => { console.error(e); process.exit(1); });
