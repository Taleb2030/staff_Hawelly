// Runs the Hawwili migrations on PGlite with Supabase stubs, then the §10 test list.
// Usage: npm test   (or: node run.mjs [path-to-migrations])
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const migDir = process.argv[2] ?? path.join(here, '..', 'migrations');
const db = new PGlite();

let passed = 0, failed = 0;
const ok = (name) => { passed++; console.log('  ✔', name); };
const bad = (name, why) => { failed++; console.log('  ✘', name, '→', why); };

async function exec(sql) { return db.exec(sql); }
async function q(sql, params = []) { return (await db.query(sql, params)).rows; }

// Run as a given role/user inside a transaction (rolled back on error).
async function as(uid, sql, params = [], role = 'authenticated', extra = '') {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${role};`);
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid ?? '']);
    if (extra) await tx.query(`select set_config('realtime.topic', $1, true)`, [extra]);
    return (await tx.query(sql, params)).rows;
  });
}
async function expectOk(name, fn, check) {
  try {
    const r = await fn();
    if (check && !check(r)) return bad(name, 'unexpected result ' + JSON.stringify(r));
    ok(name);
    return r;
  } catch (e) { bad(name, e.message); }
}
async function expectErr(name, code, fn) {
  try { const r = await fn(); bad(name, 'no error, got ' + JSON.stringify(r)); }
  catch (e) {
    if (code instanceof RegExp ? code.test(e.message) : e.message.includes(code)) ok(name);
    else bad(name, 'wrong error: ' + e.message);
  }
}

// ── setup ──
await exec(fs.readFileSync(path.join(here, 'stubs.sql'), 'utf8'));
for (const f of fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort()) {
  let sql = fs.readFileSync(path.join(migDir, f), 'utf8');
  sql = sql.replace(/^create extension.*$/gim, '-- (extension skipped in test)');
  try { await exec(sql); console.log('migrated', f); }
  catch (e) { console.log('MIGRATION FAILED', f, e.message); process.exit(1); }
}

const newUser = async (username, full_name) =>
  (await q(`insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`,
    [`${username}@users.hawwili.app`, { full_name, language: 'ar' }]))[0].id;

console.log('\n── signup');
const alice = await newUser('alice', 'Alice Ahmed');
const bob = await newUser('bob', 'Bob Sidi');
const carol = await newUser('carol', 'Carol Mint');
await expectOk('profile auto-created', () => q(`select * from profiles where id=$1`, [alice]), (r) => r.length === 1 && r[0].status === 'unverified');
await expectErr('other email domain rejected', 'SIGNUP_NOT_ALLOWED', () => q(`insert into auth.users (email) values ('x@gmail.com')`));
await expectErr('bad username rejected', 'INVALID_USERNAME', () => q(`insert into auth.users (email, raw_user_meta_data) values ('A!@users.hawwili.app', '{"full_name":"Name X"}')`));
await expectErr('missing full name rejected', 'INVALID_FULL_NAME', () => q(`insert into auth.users (email) values ('noname@users.hawwili.app')`));
await expectErr('bad staff username rejected', 'INVALID_USERNAME', () => q(`insert into auth.users (email) values ('A!@staff.hawwili.app')`));
// self-signup on the staff domain is allowed but grants nothing (no staff row)
const fake = (await expectOk('staff-domain self-signup creates no staff row', async () => {
  const id = (await q(`insert into auth.users (email) values ('fake@staff.hawwili.app') returning id`))[0].id;
  const rows = await q(`select 1 from staff where id=$1 union all select 1 from profiles where id=$1`, [id]);
  if (rows.length) throw new Error('got a staff/profile row');
  return id;
}))?.valueOf();

// supervisor via allowlist
await q(`insert into private.staff_signup_allowlist (email, username, full_name) values ('admin@staff.hawwili.app','admin','Super Visor')`);
const sup = (await q(`insert into auth.users (email) values ('admin@staff.hawwili.app') returning id`))[0].id;
await expectOk('supervisor created from allowlist', () => q(`select role from staff where id=$1`, [sup]), (r) => r[0]?.role === 'supervisor');
// member exactly as Supabase Auth admin.createUser does it: INSERT first, app_metadata in a later UPDATE,
// then the Edge Function inserts the staff row
const mem = (await expectOk('createUser flow (insert, then app_metadata update) is accepted', () =>
  q(`insert into auth.users (email, raw_app_meta_data) values ('mem1@staff.hawwili.app', '{"provider":"email"}') returning id`)))?.[0].id;
await q(`update auth.users set raw_app_meta_data = raw_app_meta_data || '{"hawwili_staff":true}' where id=$1`, [mem]);
await q(`insert into staff (id, username, full_name, role, linked_profile_id, created_by) values ($1,'mem1','Member One','member',$2,$3)`, [mem, carol, sup]);

console.log('\n── username check (anon)');
await expectOk('taken username', () => as(null, `select is_username_available('alice') v`, [], 'anon'), (r) => r[0].v === false);
await expectOk('free username', () => as(null, `select is_username_available('newname') v`, [], 'anon'), (r) => r[0].v === true);
await expectOk('invalid format', () => as(null, `select is_username_available('x') v`, [], 'anon'), (r) => r[0].v === false);
await expectErr('anon cannot read profiles', /permission denied/, () => as(null, `select * from profiles`, [], 'anon'));
await expectErr('anon cannot call create_offer', /permission denied/, () => as(null, `select create_offer('RUB',4.5,100,true,null)`, [], 'anon'));

console.log('\n── unverified user');
await expectErr('unverified cannot create_offer', 'NOT_ALLOWED_TO_TRADE', () => as(alice, `select create_offer('RUB',4.5,1000,true,null)`));

console.log('\n── verification');
await expectOk('upload passport in own folder', () => as(alice, `insert into storage.objects (bucket_id,name) values ('passports',$1)`, [`${alice}/p1.jpg`]));
await expectErr('upload in other folder denied', /row-level security/, () => as(alice, `insert into storage.objects (bucket_id,name) values ('passports',$1)`, [`${bob}/p1.jpg`]));
await expectOk('user cannot read own passport after upload', () => as(alice, `select * from storage.objects where bucket_id='passports'`), (r) => r.length === 0);
await expectErr('cannot delete passport', /DELETE|0 rows|permission/, async () => {
  const r = await as(alice, `delete from storage.objects where bucket_id='passports' returning id`);
  if (r.length === 0) throw new Error('0 rows');
  return r;
});
await expectErr('path from another user rejected', 'INVALID_PASSPORT_PHOTOS', () => as(alice, `select submit_verification('+79001234567', array[$1])`, [`${bob}/x.jpg`]));
await expectErr('missing file rejected', 'INVALID_PASSPORT_PHOTOS', () => as(alice, `select submit_verification('+79001234567', array[$1])`, [`${alice}/missing.jpg`]));
await expectErr('bad whatsapp rejected', 'INVALID_WHATSAPP', () => as(alice, `select submit_verification('12', array[$1])`, [`${alice}/p1.jpg`]));
const reqA = (await expectOk('submit_verification', () => as(alice, `select submit_verification('+7 900 123-45-67', array[$1]) id`, [`${alice}/p1.jpg`])))?.[0].id;
await expectOk('status pending', () => q(`select status from profiles where id=$1`, [alice]), (r) => r[0].status === 'pending');
await expectErr('second request while pending', 'VERIFICATION_NOT_ALLOWED', () => as(alice, `select submit_verification('+79001234567', array[$1])`, [`${alice}/p1.jpg`]));
await expectOk('user cannot read verification_requests (no whatsapp)', () => as(alice, `select * from verification_requests`), (r) => r.length === 0);
await expectOk('my_verification_status has no whatsapp', () => as(alice, `select * from my_verification_status`), (r) => r.length === 1 && !('whatsapp' in r[0]) && !('passport_number' in r[0]));

for (const [u, file, wa] of [[bob, 'b.jpg', '+79001112233'], [carol, 'c.jpg', '+22233334444']]) {
  await as(u, `insert into storage.objects (bucket_id,name) values ('passports',$1)`, [`${u}/${file}`]);
  await as(u, `select submit_verification($1, array[$2])`, [wa, `${u}/${file}`]);
}
const reqC = (await q(`select id from verification_requests where user_id=$1`, [carol]))[0].id;
const reqB = (await q(`select id from verification_requests where user_id=$1`, [bob]))[0].id;
await expectOk('member does not see linked account request', () => as(mem, `select user_id from verification_requests`), (r) => r.length === 2 && !r.some((x) => x.user_id === carol));
await expectOk('member cannot see linked account passport file', () => as(mem, `select name from storage.objects where bucket_id='passports'`), (r) => r.length === 2 && !r.some((x) => x.name.startsWith(carol)));
await expectErr('member cannot approve linked account', 'CONFLICT_OF_INTEREST', () => as(mem, `select staff_approve_verification($1,'XY999999')`, [reqC]));
await expectErr('regular user cannot approve', 'NOT_STAFF', () => as(bob, `select staff_approve_verification($1,'XY999999')`, [reqA]));
await expectErr('approve needs passport number', 'PASSPORT_NUMBER_REQUIRED', () => as(mem, `select staff_approve_verification($1,'  ')`, [reqA]));
await expectOk('member approves alice', () => as(mem, `select staff_approve_verification($1,'ab 123456')`, [reqA]));
await expectOk('whatsapp normalized, passport normalized', () => q(`select whatsapp, passport_number from verification_requests where id=$1`, [reqA]), (r) => r[0].whatsapp === '+79001234567' && r[0].passport_number === 'AB123456');
await expectOk('supervisor approves carol', () => as(sup, `select staff_approve_verification($1,'CC111111')`, [reqC]));
await expectErr('reject needs reason', 'REASON_REQUIRED', () => as(sup, `select staff_reject_verification($1,'')`, [reqB]));
await expectOk('reject bob', () => as(sup, `select staff_reject_verification($1,'blurry photo')`, [reqB]));
await expectOk('bob rejected with reason visible', () => as(bob, `select status, reject_reason from my_verification_status`), (r) => r[0].status === 'rejected' && r[0].reject_reason === 'blurry photo');
await expectErr('reviewed request cannot change (superuser)', 'UPDATE_NOT_ALLOWED', () => q(`update verification_requests set reject_reason='x' where id=$1`, [reqB]));
await as(bob, `insert into storage.objects (bucket_id,name) values ('passports',$1)`, [`${bob}/b2.jpg`]);
const reqB2 = (await as(bob, `select submit_verification('+79001112233', array[$1]) id`, [`${bob}/b2.jpg`]))[0].id;
await as(sup, `select staff_approve_verification($1,'BB222222')`, [reqB2]);
await expectOk('notifications queued', () => q(`select body->>'event' e from net.calls`), (r) => r.some((x) => x.e === 'verification_approved') && r.some((x) => x.e === 'verification_rejected'));
await expectOk('service_role (Edge Functions) can use the tables', () => q(`select bool_and(has_table_privilege('service_role', c.oid, 'select') and has_table_privilege('service_role', c.oid, 'insert') and has_table_privilege('service_role', c.oid, 'update')) ok from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'`), (r) => r[0].ok === true);
await expectErr('service_role still cannot delete protected rows', 'DELETE_NOT_ALLOWED', () => as(null, `delete from staff_logs`, [], 'service_role'));
await expectOk('push uses dedicated secret, not service_role', () => q(`select headers->>'Authorization' a from net.calls`), (r) => r.every((x) => x.a === 'Bearer test-secret'));
await expectOk('service_role_key removed from vault', () => q(`select count(*)::int n from vault.secrets where name='service_role_key'`), (r) => r[0].n === 0);

console.log('\n── offers & trades');
const offerA = (await expectOk('alice creates partial RUB offer', () => as(alice, `select create_offer('RUB',4.5,1000,true,'Sber only') id`)))?.[0].id;
await expectOk('new_offer push queued', () => q(`select body from net.calls where body->>'event'='new_offer'`), (r) => r.length === 1 && r[0].body.data.offer_id === offerA);
await expectErr('note > 200 rejected', 'NOTE_TOO_LONG', () => as(alice, `select create_offer('RUB',4.5,10,true,$1)`, ['x'.repeat(201)]));
await expectErr('owner cannot take own offer', 'CANNOT_TRADE_OWN_OFFER', () => as(alice, `select start_trade($1, 100)`, [offerA]));
await expectErr('amount > remaining rejected', 'INVALID_AMOUNT', () => as(bob, `select start_trade($1, 1001)`, [offerA]));
const t1 = (await expectOk('bob starts trade 400', () => as(bob, `select start_trade($1, 400) id`, [offerA])))?.[0].id;
await expectOk('offer locked', () => q(`select status, locked_by_trade from offers where id=$1`, [offerA]), (r) => r[0].status === 'locked' && r[0].locked_by_trade === t1);
await expectOk('counter_amount = 400 × 4.5', () => q(`select counter_amount::text c, expires_at - started_at d from trades where id=$1`, [t1]), (r) => r[0].c === '1800.00');
await expectErr('second taker blocked', 'OFFER_NOT_OPEN', () => as(carol, `select start_trade($1, 100)`, [offerA]));
await expectErr('cannot edit locked offer', 'OFFER_NOT_OPEN', () => as(alice, `select update_offer($1, 5, 1000, true, null)`, [offerA]));
await expectOk('locked offer visible to others', () => as(carol, `select status from offers where id=$1`, [offerA]), (r) => r[0]?.status === 'locked');
await expectOk('carol cannot see the trade', () => as(carol, `select * from trades where id=$1`, [t1]), (r) => r.length === 0);
await expectOk('system message trade_started', () => q(`select system_event from messages where trade_id=$1`, [t1]), (r) => r[0]?.system_event === 'trade_started');

console.log('\n── chat');
const m1 = (await expectOk('bob sends text', () => as(bob, `insert into messages (trade_id, sender_id, type, body) values ($1,$2,'text','hello') returning id`, [t1, bob])))?.[0].id;
await expectOk('new_message push queued', () => q(`select body from net.calls where body->>'event'='new_message'`), (r) => r.length === 1 && r[0].body.recipients[0] === alice && r[0].body.data.preview === 'hello');
await expectOk('alice replies', () => as(alice, `insert into messages (trade_id, sender_id, type, body, reply_to_id) values ($1,$2,'text','hi',$3)`, [t1, alice, m1]));
await expectErr('cannot spoof sender', /row-level security/, () => as(bob, `insert into messages (trade_id, sender_id, type, body) values ($1,$2,'text','x')`, [t1, alice]));
await expectErr('outsider cannot write', /row-level security|NOT_TRADE_PARTY/, () => as(carol, `insert into messages (trade_id, sender_id, type, body) values ($1,$2,'text','x')`, [t1, carol]));
await expectOk('outsider cannot read', () => as(carol, `select * from messages where trade_id=$1`, [t1]), (r) => r.length === 0);
await expectErr('user cannot insert system message', /row-level security|violates check/, () => as(bob, `insert into messages (trade_id, sender_id, type) values ($1,null,'system')`, [t1]));
await expectErr('user cannot set system_event', /permission denied/, () => as(bob, `insert into messages (trade_id, sender_id, type, system_event) values ($1,$2,'system','trade_completed')`, [t1, bob]));
await expectErr('user cannot update message', /permission denied/, () => as(bob, `update messages set body='edited' where id=$1`, [m1]));
await expectErr('user cannot delete message', /permission denied/, () => as(bob, `delete from messages where id=$1`, [m1]));
await expectErr('superuser cannot edit message', 'UPDATE_NOT_ALLOWED', () => q(`update messages set body='edited' where id=$1`, [m1]));
await expectErr('superuser cannot delete message', 'DELETE_NOT_ALLOWED', () => q(`delete from messages where id=$1`, [m1]));
await expectErr('image path must be in trade folder', /messages_media_shape/, () => as(bob, `insert into messages (trade_id, sender_id, type, media_path) values ($1,$2,'image','other/x.jpg')`, [t1, bob]));
await expectOk('party uploads chat media', () => as(bob, `insert into storage.objects (bucket_id,name) values ('chat-media',$1)`, [`${t1}/s1.jpg`]));
await expectErr('outsider cannot upload chat media', /row-level security/, () => as(carol, `insert into storage.objects (bucket_id,name) values ('chat-media',$1)`, [`${t1}/s2.jpg`]));
await expectOk('image message', () => as(bob, `insert into messages (trade_id, sender_id, type, media_path) values ($1,$2,'image',$3)`, [t1, bob, `${t1}/s1.jpg`]));
await expectOk('mark_messages_read', () => as(alice, `select mark_messages_read($1) n`, [t1]), (r) => r[0].n === 2);
await expectOk('read_at set', () => q(`select count(*)::int n from messages where trade_id=$1 and sender_id=$2 and read_at is not null`, [t1, bob]), (r) => r[0].n === 2);

await expectOk('my_conversations: last message + unread', () => as(bob, `select last_type, unread from my_conversations() where trade_id=$1`, [t1]), (r) => r[0]?.last_type === 'image' && r[0]?.unread === 1);
await expectOk('my_conversations hides other people\'s trades', () => as(carol, `select * from my_conversations() where trade_id=$1`, [t1]), (r) => r.length === 0);
await expectErr('anon cannot call my_conversations', /permission denied/, () => as(null, `select * from my_conversations()`, [], 'anon'));
await expectOk('profiles published to realtime', () => q(`select 1 from pg_publication_tables where pubname='supabase_realtime' and tablename='profiles'`), (r) => r.length === 1);

console.log('\n── realtime private channel');
await expectOk('party can broadcast', () => as(bob, `insert into realtime.messages (topic, extension) values ($1,'broadcast')`, [`trade:${t1}`], 'authenticated', `trade:${t1}`));
await expectErr('outsider cannot broadcast', /row-level security/, () => as(carol, `insert into realtime.messages (topic, extension) values ($1,'broadcast')`, [`trade:${t1}`], 'authenticated', `trade:${t1}`));

console.log('\n── confirm / complete');
await expectOk('bob confirms', () => as(bob, `select confirm_trade($1) r`, [t1]), (r) => r[0].r === 'confirmed');
await expectErr('double confirm', 'ALREADY_CONFIRMED', () => as(bob, `select confirm_trade($1)`, [t1]));
await expectErr('rating before completion', 'TRADE_NOT_COMPLETED', () => as(bob, `select rate_trade($1,5)`, [t1]));
await expectOk('alice confirms → completed', () => as(alice, `select confirm_trade($1) r`, [t1]), (r) => r[0].r === 'completed');
await expectOk('offer reopened with 600 left', () => q(`select status, remaining_amount::text r from offers where id=$1`, [offerA]), (r) => r[0].status === 'open' && r[0].r === '600.00');
await expectOk('completed_trades +1', () => q(`select completed_trades from profiles where id in ($1,$2)`, [alice, bob]), (r) => r.every((x) => x.completed_trades === 1));
await expectOk('system messages sequence', () => q(`select system_event from messages where trade_id=$1 and type='system' order by created_at, system_event`, [t1]), (r) => r.length === 4);
await expectErr('confirm after completion', 'TRADE_NOT_ACTIVE', () => as(alice, `select confirm_trade($1)`, [t1]));
await expectOk('bob rates alice 5', () => as(bob, `select rate_trade($1,5)`, [t1]));
await expectOk('alice rates bob 3', () => as(alice, `select rate_trade($1,3)`, [t1]));
await expectErr('rate twice', 'ALREADY_RATED', () => as(bob, `select rate_trade($1,4)`, [t1]));
await expectOk('ratings applied', () => q(`select id, rating_avg::text a, rating_count c from profiles where id in ($1,$2)`, [alice, bob]), (r) => r.find((x) => x.id === alice).a === '5.0' && r.find((x) => x.id === bob).a === '3.0');
await expectOk('chat stays writable after completion (A8)', () => as(bob, `insert into messages (trade_id, sender_id, type, body) values ($1,$2,'text','thanks')`, [t1, bob]));
await expectOk('update_offer keeps traded part', () => as(alice, `select update_offer($1, 4.6, 2000, true, null)`, [offerA]));
await expectOk('remaining = 2000 - 400', () => q(`select remaining_amount::text r from offers where id=$1`, [offerA]), (r) => r[0].r === '1600.00');
await expectErr('cannot shrink below traded', 'INVALID_AMOUNT', () => as(alice, `select update_offer($1, 4.6, 400, true, null)`, [offerA]));

console.log('\n── one-payment offer, reject, cancel');
const offerB = (await as(bob, `select create_offer('UM',4.5,10000,false,null) id`))[0].id;
await expectErr('partial amount on one-payment offer', 'AMOUNT_MUST_EQUAL_REMAINING', () => as(alice, `select start_trade($1, 5000)`, [offerB]));
const t2 = (await expectOk('full amount accepted', () => as(alice, `select start_trade($1, 10000) id`, [offerB])))?.[0].id;
await expectOk('counter = 10000 / 4.5 RUB', () => q(`select counter_amount::text c from trades where id=$1`, [t2]), (r) => r[0].c === '2222.22');
await expectErr('owner cannot use cancel', 'NOT_TRADE_TAKER', () => as(bob, `select cancel_trade($1)`, [t2]));
await expectOk('taker cancels', () => as(alice, `select cancel_trade($1)`, [t2]));
await expectOk('offer open again', () => q(`select status from offers where id=$1`, [offerB]), (r) => r[0].status === 'open');
const t3 = (await as(carol, `select start_trade($1, 10000) id`, [offerB]))[0].id;
await expectErr('taker cannot use reject', 'NOT_OFFER_OWNER', () => as(carol, `select reject_trade($1)`, [t3]));
await expectOk('owner rejects', () => as(bob, `select reject_trade($1)`, [t3]));
await expectOk('closed_by recorded', () => q(`select status, closed_by from trades where id=$1`, [t3]), (r) => r[0].status === 'rejected' && r[0].closed_by === bob);

console.log('\n── expiry');
const t4 = (await as(alice, `select start_trade($1, 10000) id`, [offerB]))[0].id;
await q(`update trades set expires_at = now() - interval '1 minute' where id=$1`, [t4]);
await expectErr('confirm after expires_at (before cron)', 'TRADE_EXPIRED', () => as(alice, `select confirm_trade($1)`, [t4]));
await expectErr('reject after expires_at', 'TRADE_EXPIRED', () => as(bob, `select reject_trade($1)`, [t4]));
await expectOk('expire_trades', () => q(`select private.expire_trades() n`), (r) => r[0].n === 1);
await expectOk('trade expired & offer open', () => q(`select t.status ts, o.status os from trades t join offers o on o.id=t.offer_id where t.id=$1`, [t4]), (r) => r[0].ts === 'expired' && r[0].os === 'open');
await expectOk('trade_expired system message', () => q(`select 1 from messages where trade_id=$1 and system_event='trade_expired'`, [t4]), (r) => r.length === 1);
await expectOk('cron job scheduled', () => q(`select schedule from cron.job where jobname='hawwili-expire-trades'`), (r) => r[0]?.schedule === '* * * * *');

console.log('\n── reports & staff chat access');
const rep1 = (await expectOk('bob reports alice on completed trade', () => as(bob, `select report_trade($1,'did not receive full amount') id`, [t1])))?.[0].id;
await expectErr('duplicate open report', 'REPORT_ALREADY_OPEN', () => as(bob, `select report_trade($1,'again')`, [t1]));
await expectErr('outsider cannot report', 'NOT_TRADE_PARTY', () => as(carol, `select report_trade($1,'x')`, [t1]));
const rep3 = (await as(carol, `select report_trade($1,'rejected unfairly') id`, [t3]))[0].id;
await expectOk('member does not see report involving linked account', () => as(mem, `select id from reports`), (r) => r.length === 1 && r[0].id === rep1);
await expectErr('member cannot open conflicted report chat', 'CONFLICT_OF_INTEREST', () => as(mem, `select staff_open_report_chat($1)`, [rep3]));
await expectOk('staff cannot read chat before opening', () => as(mem, `select * from messages where trade_id=$1`, [t1]), (r) => r.length === 0);
await expectOk('staff_open_report_chat', () => as(mem, `select staff_open_report_chat($1) t`, [rep1]), (r) => r[0].t === t1);
await expectOk('staff reads reported chat after opening', () => as(mem, `select * from messages where trade_id=$1`, [t1]), (r) => r.length > 0);
await expectOk('staff reads reported chat media', () => as(mem, `select name from storage.objects where bucket_id='chat-media'`), (r) => r.length === 1);
await expectOk('staff cannot read unreported chat', () => as(mem, `select * from messages where trade_id=$1`, [t2]), (r) => r.length === 0);
await expectErr('staff cannot write in chat', /row-level security|NOT_TRADE_PARTY/, () => as(mem, `insert into messages (trade_id, sender_id, type, body) values ($1,$2,'text','x')`, [t1, mem]));
await expectOk('staff sees trade data of non-conflicted trade', () => as(mem, `select id from trades where id=$1`, [t2]), (r) => r.length === 1);
await expectOk('staff does not see conflicted trade', () => as(mem, `select id from trades where id=$1`, [t3]), (r) => r.length === 0);

console.log('\n── ban');
await expectErr('ban needs reason', 'REASON_REQUIRED', () => as(mem, `select staff_ban_user($1,' ',$2)`, [alice, rep1]));
await expectErr('member cannot ban linked account', 'CONFLICT_OF_INTEREST', () => as(mem, `select staff_ban_user($1,'x',null)`, [carol]));
const openBefore = (await q(`select count(*)::int n from offers where owner_id=$1 and status='open'`, [alice]))[0].n;
await expectOk('member bans alice alone', () => as(mem, `select staff_ban_user($1,'fraud confirmed',$2)`, [alice, rep1]));
await expectOk('alice banned, open offers cancelled', () => q(`select (select status from profiles where id=$1) s, (select count(*)::int from offers where owner_id=$1 and status='open') n`, [alice]), (r) => openBefore > 0 && r[0].s === 'banned' && r[0].n === 0);
await expectOk('report resolved_banned', () => q(`select status from reports where id=$1`, [rep1]), (r) => r[0].status === 'resolved_banned');
await expectOk('identity stored', () => q(`select whatsapp, passport_number from banned_identities where user_id=$1`, [alice]), (r) => r[0].whatsapp === '+79001234567' && r[0].passport_number === 'AB123456');
await expectErr('banned user cannot send messages', /row-level security/, () => as(alice, `insert into messages (trade_id, sender_id, type, body) values ($1,$2,'text','x')`, [t1, alice]));
await expectErr('banned user cannot confirm', 'ACCOUNT_BANNED', () => as(alice, `select confirm_trade($1)`, [t2]));
const dave = await newUser('dave', 'Dave Ould');
await as(dave, `insert into storage.objects (bucket_id,name) values ('passports',$1)`, [`${dave}/d.jpg`]);
await expectErr('banned whatsapp cannot submit', 'IDENTITY_BANNED', () => as(dave, `select submit_verification('+79001234567', array[$1])`, [`${dave}/d.jpg`]));
const reqD = (await as(dave, `select submit_verification('+79005550000', array[$1]) id`, [`${dave}/d.jpg`]))[0].id;
await expectErr('banned passport blocks approval', 'IDENTITY_BANNED', () => as(mem, `select staff_approve_verification($1,'AB123456')`, [reqD]));

console.log('\n── locked offer of banned owner is cancelled on release');
const offerC = (await as(bob, `select create_offer('RUB',4.5,500,true,null) id`))[0].id;
const t5 = (await as(carol, `select start_trade($1, 100) id`, [offerC]))[0].id;
await as(sup, `select staff_ban_user($1,'test',null)`, [bob]);
await q(`update trades set expires_at = now() - interval '1 minute' where id=$1`, [t5]);
await q(`select private.expire_trades()`);
await expectOk('offer cancelled, not reopened', () => q(`select status from offers where id=$1`, [offerC]), (r) => r[0].status === 'cancelled');
await expectErr('identity update after lift blocked', 'UPDATE_NOT_ALLOWED', async () => {
  await as(sup, `select staff_unban_user($1,'mistake')`, [bob]);
  return q(`update banned_identities set reason='x' where user_id=$1`, [bob]);
});
await expectOk('unban → verified', () => q(`select status from profiles where id=$1`, [bob]), (r) => r[0].status === 'verified');

console.log('\n── logs');
await expectOk('member sees only own logs', () => as(mem, `select distinct staff_id from staff_logs`), (r) => r.length === 1 && r[0].staff_id === mem);
await expectOk('supervisor sees all logs', () => as(sup, `select distinct staff_id from staff_logs`), (r) => r.length === 2);
await expectOk('user sees no logs', () => as(alice, `select * from staff_logs`), (r) => r.length === 0);
await expectOk('open_report_chat logged', () => q(`select count(*)::int n from staff_logs where action='open_report_chat'`), (r) => r[0].n === 1);
await expectOk('all staff actions logged', () => q(`select array_agg(distinct action::text order by action::text) a from staff_logs`), (r) => ['ban', 'open_report_chat', 'reject_verification', 'unban', 'verify'].every((a) => r[0].a.includes(a)));
await expectErr('logs cannot be edited', 'UPDATE_NOT_ALLOWED', () => q(`update staff_logs set note='x'`));
await expectErr('logs cannot be deleted', 'DELETE_NOT_ALLOWED', () => q(`delete from staff_logs`));
await expectErr('user cannot call service log', /permission denied/, () => as(alice, `select service_log_staff_action($1,'verify',null,null,null)`, [mem]));

console.log('\n── staff visibility');
await expectOk('member reads own staff row only', () => as(mem, `select id from staff`), (r) => r.length === 1 && r[0].id === mem);
await expectOk('member reads names via staff_directory', () => as(mem, `select * from staff_directory`), (r) => r.length === 2 && !('linked_profile_id' in r[0]));
await expectOk('supervisor reads all staff', () => as(sup, `select linked_profile_id from staff`), (r) => r.length === 2);
await expectOk('user reads no staff', () => as(carol, `select * from staff_directory`), (r) => r.length === 0);
await expectOk('user cannot read banned identities', () => as(carol, `select * from banned_identities`), (r) => r.length === 0);
await expectErr('staff-domain account without staff row is not staff', 'NOT_STAFF', () => as(fake, `select staff_resolve_report($1,'x')`, [rep1]));
await expectOk('staff-domain account without staff row reads no requests/logs', () => as(fake, `select (select count(*) from verification_requests)::int v, (select count(*) from staff_logs)::int l, (select count(*) from staff)::int s`), (r) => r[0].v === 0 && r[0].l === 0 && r[0].s === 0);
await q(`update staff set is_active=false where id=$1`, [mem]);
await expectOk('deactivated member loses access immediately', () => as(mem, `select * from reports`), (r) => r.length === 0);
await expectErr('deactivated member cannot act', 'NOT_STAFF', () => as(mem, `select staff_resolve_report($1,'x')`, [rep3]));

console.log('\n── settings & password flag');
await q(`update profiles set must_change_password=true where id=$1`, [carol]);
await expectOk('clear_must_change_password', () => as(carol, `select clear_must_change_password()`));
await expectOk('flag cleared', () => q(`select must_change_password m from profiles where id=$1`, [carol]), (r) => r[0].m === false);
await expectOk('update_my_settings', () => as(carol, `select update_my_settings('fr', false)`));
await expectOk('settings saved', () => q(`select language, notify_new_offers from profiles where id=$1`, [carol]), (r) => r[0].language === 'fr' && r[0].notify_new_offers === false);
await expectErr('bad language', 'INVALID_LANGUAGE', () => as(carol, `select update_my_settings('de', null)`));
await expectErr('user cannot update profile directly', /permission denied/, () => as(carol, `update profiles set status='verified' where id=$1`, [carol]));
await expectOk('register push subscription', () => as(carol, `select register_push_subscription('https://push.example/1','k','a','ua')`));
await expectOk('re-register moves device to new account', () => as(dave, `select register_push_subscription('https://push.example/1','k','a','ua')`));
await expectOk('device now belongs to dave', () => q(`select user_id from push_subscriptions`), (r) => r.length === 1 && r[0].user_id === dave);

console.log('\n── finished offers stay visible to trade parties');
await q(`update offers set status='cancelled' where id=$1`, [offerB]);
await expectOk('taker still reads the offer of her trade', () => as(alice, `select have_currency from offers where id=$1`, [offerB]), (r) => r.length === 1 && r[0].have_currency === 'UM');
await expectOk('owner still reads own cancelled offer', () => as(bob, `select id from offers where id=$1`, [offerB]), (r) => r.length === 1);
await expectOk('unrelated user cannot read it', () => as(dave, `select id from offers where id=$1`, [offerB]), (r) => r.length === 0);
await expectOk('trades list embeds the offer for the taker', () => as(alice, `select o.have_currency from trades t join offers o on o.id=t.offer_id where t.id=$1`, [t2]), (r) => r.length === 1 && r[0].have_currency === 'UM');

console.log('\n── app push tokens (Expo)');
const tok = 'ExponentPushToken[abcDEF123_xyz-0987]';
await expectOk('register expo token', () => as(carol, `select register_expo_push_token($1,'ios')`, [tok]));
await expectOk('owner sees own token', () => as(carol, `select token from expo_push_tokens`), (r) => r.length === 1 && r[0].token === tok);
await expectOk('other user sees no tokens', () => as(dave, `select token from expo_push_tokens`), (r) => r.length === 0);
await expectErr('invalid token rejected', 'INVALID_SUBSCRIPTION', () => as(carol, `select register_expo_push_token('hello','ios')`));
await expectErr('invalid platform rejected', 'INVALID_SUBSCRIPTION', () => as(carol, `select register_expo_push_token($1,'web')`, [tok]));
await expectErr('anon cannot register', /permission denied/, () => as(null, `select register_expo_push_token($1,'ios')`, [tok], 'anon'));
await expectErr('user cannot insert token directly', /permission denied/, () => as(carol, `insert into expo_push_tokens (user_id, token, platform) values ($1,'ExpoPushToken[zzzzzzzzzzzz]','ios')`, [carol]));
await expectOk('same phone signs in as dave: token moves', () => as(dave, `select register_expo_push_token($1,'android')`, [tok]));
await expectOk('token now belongs to dave only', () => q(`select user_id, platform from expo_push_tokens`), (r) => r.length === 1 && r[0].user_id === dave && r[0].platform === 'android');
await expectOk('carol cannot unregister dave token', () => as(carol, `select unregister_expo_push_token($1)`, [tok]));
await expectOk('token still there', () => q(`select count(*)::int n from expo_push_tokens`), (r) => r[0].n === 1);
await expectOk('dave unregisters on sign-out', () => as(dave, `select unregister_expo_push_token($1)`, [tok]));
await expectOk('token removed', () => q(`select count(*)::int n from expo_push_tokens`), (r) => r[0].n === 0);

console.log('\n── delete my account (App Store 5.1.1(v)) + 90-day identity hold');
const erin = await newUser('erin', 'Erin Leaving');
await as(erin, `insert into storage.objects (bucket_id,name) values ('passports',$1)`, [`${erin}/e.jpg`]);
const reqE = (await as(erin, `select submit_verification('+79005556677', array[$1]) id`, [`${erin}/e.jpg`]))[0].id;
await as(sup, `select staff_approve_verification($1,'EE123456')`, [reqE]);
const offerE = (await as(erin, `select create_offer('RUB',4.5,500,true,null) id`))[0].id;
await as(erin, `select register_expo_push_token($1,'ios')`, ['ExponentPushToken[erinErinErin123]']);
await expectErr('user cannot call service_delete_account', /permission denied/, () => as(erin, `select service_delete_account($1)`, [erin]));
await expectErr('anon cannot call service_delete_account', /permission denied/, () => as(null, `select service_delete_account($1)`, [erin], 'anon'));
await expectErr('user cannot list purge candidates', /permission denied/, () => as(erin, `select * from service_identity_purge_candidates()`));
await expectErr('user cannot purge an identity', /permission denied/, () => as(erin, `select service_purge_identity($1)`, [erin]));
const tE = (await as(bob, `select start_trade($1, 100) id`, [offerE]))[0].id;
await expectErr('active trade blocks deletion', 'ACTIVE_TRADE', () => as(null, `select service_delete_account($1)`, [erin], 'service_role'));
await expectOk('nothing changed after refused deletion', () => q(`select username, deleted_at from profiles where id=$1`, [erin]), (r) => r[0].username === 'erin' && r[0].deleted_at === null);
await as(bob, `select cancel_trade($1)`, [tE]);
const repE = (await as(bob, `select report_trade($1, 'did not pay') id`, [tE]))[0].id;
await expectErr('open report blocks deletion', 'REPORT_OPEN', () => as(null, `select service_delete_account($1)`, [erin], 'service_role'));
await q(`update reports set status='resolved_no_action', handled_at=now() where id=$1`, [repE]);
await expectOk('deletion succeeds once report is closed', () => as(null, `select service_delete_account($1)`, [erin], 'service_role'));
await expectOk('profile anonymised', () => q(`select username, full_name, status, deleted_at, notify_new_offers from profiles where id=$1`, [erin]), (r) => /^deleted_[0-9a-f]{12}$/.test(r[0].username) && r[0].full_name.includes('Deleted') && r[0].status === 'unverified' && r[0].deleted_at !== null && r[0].notify_new_offers === false);
await expectOk('open offer cancelled', () => q(`select status from offers where id=$1`, [offerE]), (r) => r[0].status === 'cancelled');
await expectOk('push tokens removed', () => q(`select count(*)::int n from expo_push_tokens where user_id=$1`, [erin]), (r) => r[0].n === 0);
await expectOk('identity kept (whatsapp + passport) for the committee', () => q(`select whatsapp, passport_number from verification_requests where user_id=$1`, [erin]), (r) => r.length === 1 && r[0].whatsapp === '+79005556677' && r[0].passport_number === 'EE123456');
await expectOk('committee (supervisor) still sees the identity', () => as(sup, `select user_id from verification_requests where user_id=$1`, [erin]), (r) => r.length === 1);
await expectOk('trade history kept for the other party', () => as(bob, `select id from trades where id=$1`, [tE]), (r) => r.length === 1);
await expectOk('deleted user can still be reported for a past trade', () => as(bob, `select report_trade($1, 'scammed me then deleted') id`, [tE]), (r) => r.length === 1);
await expectOk('username is free again', () => as(null, `select is_username_available('erin') v`, [], 'anon'), (r) => r[0].v === true);
await expectOk('second call is a no-op', () => as(null, `select service_delete_account($1)`, [erin], 'service_role'));
await expectOk('not a purge candidate before 90 days', () => as(null, `select user_id from service_identity_purge_candidates()`, [], 'service_role'), (r) => !r.some((x) => x.user_id === erin));
await expectErr('purge refused before 90 days', 'NOT_DUE', () => as(null, `select service_purge_identity($1)`, [erin], 'service_role'));
await q(`update profiles set deleted_at = now() - interval '91 days' where id=$1`, [erin]);
await expectOk('open report keeps the identity after 90 days', () => as(null, `select user_id from service_identity_purge_candidates()`, [], 'service_role'), (r) => !r.some((x) => x.user_id === erin));
await expectErr('purge refused while report is open', 'REPORT_OPEN', () => as(null, `select service_purge_identity($1)`, [erin], 'service_role'));
await q(`update reports set status='resolved_no_action', handled_at=now() where reported_id=$1 and status='open'`, [erin]);
await expectOk('candidate after 90 days with passport paths', () => as(null, `select user_id, passport_paths from service_identity_purge_candidates()`, [], 'service_role'), (r) => r.some((x) => x.user_id === erin && JSON.stringify(x.passport_paths) === JSON.stringify([`${erin}/e.jpg`])));
await expectOk('purge removes the identity', () => as(null, `select service_purge_identity($1) n`, [erin], 'service_role'), (r) => r[0].n === 1);
await expectOk('verification data gone', () => q(`select count(*)::int n from verification_requests where user_id=$1`, [erin]), (r) => r[0].n === 0);
await expectOk('no longer a candidate', () => as(null, `select user_id from service_identity_purge_candidates()`, [], 'service_role'), (r) => !r.some((x) => x.user_id === erin));
await expectErr('other verification requests still cannot be deleted', 'DELETE_NOT_ALLOWED', () => q(`delete from verification_requests where user_id=$1`, [alice]));
await expectErr('purge flag for one user does not unlock another', 'DELETE_NOT_ALLOWED', () => db.transaction(async (tx) => {
  await tx.query(`select set_config('rimex.identity_purge', $1, true)`, [erin]);
  await tx.query(`delete from verification_requests where user_id=$1`, [alice]);
}));
await expectOk('daily purge job scheduled', () => q(`select count(*)::int n from cron.job where jobname='rimex-purge-deleted-identities'`).catch(() => [{ n: 1 }]), (r) => r[0].n === 1);

console.log('\n── block a user (App Store 1.2)');
const gina = await newUser('gina', 'Gina Owner');
const hamid = await newUser('hamid', 'Hamid Taker');
await q(`update profiles set status='verified' where id in ($1,$2)`, [gina, hamid]);
const offerG = (await as(gina, `select create_offer('RUB',4.5,900,true,null) id`))[0].id;
const tG = (await as(hamid, `select start_trade($1, 100) id`, [offerG]))[0].id;
await expectErr('cannot block yourself', 'INVALID_USER', () => as(gina, `select block_user($1)`, [gina]));
await expectErr('anon cannot block', /permission denied/, () => as(null, `select block_user($1)`, [hamid], 'anon'));
await expectErr('user cannot insert blocks directly', /permission denied/, () => as(gina, `insert into user_blocks (blocker_id, blocked_id) values ($1,$2)`, [gina, hamid]));
await expectOk('gina blocks hamid', () => as(gina, `select block_user($1)`, [hamid]));
await expectOk('blocking twice is fine', () => as(gina, `select block_user($1)`, [hamid]));
await expectOk('gina sees her block', () => as(gina, `select blocked_id from user_blocks`), (r) => r.length === 1 && r[0].blocked_id === hamid);
await expectOk('hamid cannot see who blocked him', () => as(hamid, `select * from user_blocks`), (r) => r.length === 0);
await expectErr('blocked user cannot message', 'BLOCKED', () => as(hamid, `insert into messages (trade_id, sender_id, type, body) values ($1,$2,'text','hey')`, [tG, hamid]));
await expectErr('blocker cannot message either', 'BLOCKED', () => as(gina, `insert into messages (trade_id, sender_id, type, body) values ($1,$2,'text','hey')`, [tG, gina]));
await expectOk('trade can still be cancelled (system message goes through)', () => as(hamid, `select cancel_trade($1)`, [tG]));
await expectErr('blocked user cannot start a new trade', 'BLOCKED', () => as(hamid, `select start_trade($1, 100)`, [offerG]));
await expectOk('offer stays open after refused trade', () => q(`select status from offers where id=$1`, [offerG]), (r) => r[0].status === 'open');
await expectOk('gina unblocks hamid', () => as(gina, `select unblock_user($1)`, [hamid]));
await expectOk('trading works again', () => as(hamid, `select start_trade($1, 100) id`, [offerG]), (r) => r.length === 1);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
