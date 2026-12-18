import Link from 'next/link';
import { getDb } from '@/lib/db/client';
import { GROUPS, ACCOUNT_TYPE_LABELS, AVATAR_COLORS, type Group } from '@/lib/constants';
import { addMonths, monthLabel } from '@/lib/dates';
import { formatCents } from '@/lib/money';
import type { Profile } from '@/lib/db/repo/profiles';
import { listProfiles } from '@/lib/db/repo/profiles';
import { categoryUsage, listCategories } from '@/lib/db/repo/setup';
import { listRules } from '@/lib/db/repo/rules';
import { CategoryPicker } from '@/components/CategoryPicker';
import { listAccounts } from '@/lib/db/repo/accounts';
import { plannedFor } from '@/lib/db/repo/budgets';
import { PALETTE_SWATCHES } from '@/lib/palette-swatches';
import { ActionForm, SubmitButton } from '@/components/ActionForm';
import { DialogButton } from '@/components/DialogButton';
import { ImportForm } from '@/components/ImportForm';
import { Icon } from '@/components/Icon';
import { Avatar } from '@/components/Avatar';
import { AvatarPicker } from '@/components/AvatarPicker';
import { AccountForm } from './AccountForm';
import {
  addCategoryAction, setAvatarAction, addRuleAction, deleteRuleAction, backupAction, changePasswordAction, removePasswordAction, addPasswordAction, deleteProfileAction, deleteCategoryAction, renameCategoryAction, saveAppearanceAction, saveBudgetAction,
} from './actions';

const label = (text: string, input: React.ReactNode) => (
  <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
    <span className="th">{text}</span>
    {input}
  </label>
);

// ---------------------------------------------------------------- categories
export async function CategoriesTab({ me }: { me: Profile }) {
  const db = getDb();
  const cats = await listCategories(db, me.id);
  const usage = await categoryUsage(db, me.id);
  return (
    <div className="row">
      {GROUPS.map((g: Group) => (
        <section key={g} className="card" style={{ flex: '1 1 320px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
            <h2>{g}</h2>
            <span className="muted small num">{cats[g].length ? `${cats[g].length} subcategories` : 'no subcategories'}</span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {cats[g].map((s) => {
              const used = usage.get(`${g}|${s}`) ?? 0;
              return (
                <DialogButton key={s} label={s} className="chip-btn" title={s} kicker={`${g} subcategory`}>
                  <p className="muted small" style={{ margin: 0 }}>{used ? `${used} transaction${used === 1 ? '' : 's'} use this.` : 'Nothing uses this yet.'}</p>
                  <ActionForm action={renameCategoryAction} closeOnOk style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <input type="hidden" name="grp" value={g} />
                    <input type="hidden" name="old" value={s} />
                    {label('Rename', <span className="field field-lg"><input name="name" defaultValue={s} required /></span>)}
                    <div><SubmitButton>Save name</SubmitButton></div>
                  </ActionForm>
                  <ActionForm action={deleteCategoryAction} closeOnOk style={{ borderTop: '1px solid var(--rule)', paddingTop: 14 }}>
                    <input type="hidden" name="grp" value={g} />
                    <input type="hidden" name="old" value={s} />
                    <p className="muted small" style={{ margin: '0 0 8px' }}>{used ? 'To delete it, first move its transactions to another category.' : 'Deleting removes it from your lists.'}</p>
                    <SubmitButton className="btn btn-sm" pendingLabel="Deleting…" disabled={used > 0}>Delete “{s.trim()}”</SubmitButton>
                  </ActionForm>
                </DialogButton>
              );
            })}
          </div>
          <ActionForm action={addCategoryAction} resetOnOk style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input type="hidden" name="grp" value={g} />
            <span className="field" style={{ flex: '1 1 160px' }}><input name="name" placeholder={`New ${g.toLowerCase()} category`} aria-label={`New ${g} category`} autoComplete="off" /></span>
            <SubmitButton className="btn" pendingLabel="Adding…">Add</SubmitButton>
          </ActionForm>
        </section>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- accounts
export async function AccountsTab({ me }: { me: Profile }) {
  const accounts = await listAccounts(getDb(), me.id);
  const blank = { name: '', type: 'credit' as const, bank: 'Discover', last4: '', limit: '', importPdfs: true };
  return (
    <section className="card" style={{ padding: '8px 24px 12px' }}>
      <div className="card-head" style={{ paddingTop: 14 }}>
        <p className="muted" style={{ margin: 0, fontSize: 14, maxWidth: 560 }}>{me.name}’s cards and bank accounts. Statement PDFs will go into the account with the same bank and last 4 digits.</p>
        <DialogButton label="Add account" className="btn btn-primary" icon="plus" title="Add an account" kicker="New account"><AccountForm account={blank} /></DialogButton>
      </div>
      <div className="scroll"><div style={{ minWidth: 680 }}>
        <div className="th" style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.4fr) 110px minmax(0,1.2fr) 120px 100px 72px', gap: 12, padding: '12px 0' }}>
          <span>Account</span><span>Type</span><span>Bank</span><span>Statements</span><span className="right">Limit</span><span />
        </div>
        {accounts.length === 0 && <p className="muted list-row" style={{ margin: 0, padding: '20px 0' }}>No accounts yet. Add your cards and bank accounts so transactions can say where they came from.</p>}
        {accounts.map((a) => (
          <div key={a.id} className="list-row" style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.4fr) 110px minmax(0,1.2fr) 120px 100px 72px', gap: 12, alignItems: 'center', padding: '8px 0' }}>
            <span style={{ fontWeight: 600 }}>{a.name}{a.last4 && <span className="muted small num"> ·· {a.last4}</span>}</span>
            <span className="muted">{ACCOUNT_TYPE_LABELS[a.type]}</span>
            <span>{a.bank ?? '–'}</span>
            <span className={`small ${a.importPdfs ? 'good' : 'muted'}`} style={{ fontWeight: 500 }}>{a.importPdfs ? 'From PDFs' : 'Typed in'}</span>
            <span className="num muted right">{a.creditLimitCents ? formatCents(a.creditLimitCents) : '–'}</span>
            <span className="right">
              <DialogButton label="Edit" title={a.name} kicker="Edit account">
                <AccountForm account={{ id: a.id, name: a.name, type: a.type, bank: a.bank ?? '', last4: a.last4 ?? '', limit: a.creditLimitCents ? String(a.creditLimitCents / 100) : '', importPdfs: a.importPdfs }} />
              </DialogButton>
            </span>
          </div>
        ))}
      </div></div>
    </section>
  );
}

// ---------------------------------------------------------------- budget amounts
export async function BudgetTab({ me, month, current }: { me: Profile; month: string; current: string }) {
  const db = getDb();
  const cats = await listCategories(db, me.id);
  const planned = await plannedFor(db, me.id, month);
  const items: { grp: Group; sub: string }[] = [];
  for (const g of GROUPS) if (g !== 'Debts') for (const s of cats[g]) items.push({ grp: g, sub: s });
  const total = (g: Group[]) => [...planned].filter(([k]) => g.includes(k.split('|')[0] as Group)).reduce((s, [, v]) => s + v, 0);
  const prev = addMonths(month, -1);
  const next = addMonths(month, 1);

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>Monthly amounts · {monthLabel(month)}</h2>
          <p className="sub num">Expenses {formatCents(total(['Expenses']))} · Bills {formatCents(total(['Bills']))} · Savings {formatCents(total(['Savings']))}</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Link className="btn icon-btn" href={`/settings?tab=budget&bm=${prev}`} aria-label={`Previous month, ${monthLabel(prev)}`}><Icon name="chevL" /></Link>
          <Link className="btn icon-btn" href={`/settings?tab=budget&bm=${next}`} aria-label={`Next month, ${monthLabel(next)}`}><Icon name="chevR" /></Link>
          {month !== current && <Link className="btn" href="/settings?tab=budget">This month</Link>}
        </div>
      </div>
      <p className="muted small" style={{ margin: '0 0 8px' }}>Amounts you set apply from {monthLabel(month)} onward, until you change them in a later month. Leave a box empty for no plan.</p>
      {items.length === 0 ? <p className="muted">Add some categories first.</p> : (
        <ActionForm action={saveBudgetAction}>
          <input type="hidden" name="month" value={month} />
          <input type="hidden" name="count" value={items.length} />
          {GROUPS.filter((g) => g !== 'Debts' && cats[g].length > 0).map((g) => (
            <div key={g} style={{ marginTop: 14 }}>
              <div className="th" style={{ padding: '6px 0' }}>{g}</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0 32px' }}>
                {cats[g].map((s) => {
                  const i = items.findIndex((x) => x.grp === g && x.sub === s);
                  const v = planned.get(`${g}|${s}`);
                  return (
                    <label key={s} className="list-row" style={{ flex: '1 1 260px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '8px 0' }}>
                      <input type="hidden" name={`g${i}`} value={g} />
                      <input type="hidden" name={`s${i}`} value={s} />
                      <span>{s}</span>
                      <span className="field money-in"><span className="muted">$</span><input name={`v${i}`} inputMode="decimal" defaultValue={v ? (v / 100).toFixed(2) : ''} className="num" aria-label={`Planned amount for ${s}`} /></span>
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
          <div style={{ marginTop: 18 }}><SubmitButton>Save amounts</SubmitButton></div>
        </ActionForm>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- appearance
export function AppearanceTab({ me }: { me: Profile }) {
  return (
    <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <h2>Colors</h2>
        <p className="sub">Saved for {me.name}’s profile only.</p>
      </div>
      <div className="row" style={{ gap: 12 }}>
        {PALETTE_SWATCHES.map((p) => (
          <form key={p.id} action={saveAppearanceAction} style={{ flex: '1 1 170px', display: 'flex' }}>
            <input type="hidden" name="palette" value={p.id} />
            <input type="hidden" name="mode" value={me.mode} />
            <button type="submit" className="pal" aria-pressed={me.palette === p.id} style={{ width: '100%' }}>
              <span className="sw" aria-hidden="true">{p.sw.map((c, i) => <i key={i} style={{ background: c }} />)}</span>
              {p.label}
            </button>
          </form>
        ))}
      </div>
      <div>
        <h2 style={{ marginTop: 8 }}>Light or dark</h2>
        <p className="sub">Auto follows the device you’re using.</p>
      </div>
      <div className="seg" role="group" aria-label="Light or dark" style={{ alignSelf: 'flex-start' }}>
        {(['auto', 'light', 'dark'] as const).map((m) => (
          <form key={m} action={saveAppearanceAction} style={{ display: 'contents' }}>
            <input type="hidden" name="palette" value={me.palette} />
            <input type="hidden" name="mode" value={m} />
            <button type="submit" aria-pressed={me.mode === m}>{m[0].toUpperCase() + m.slice(1)}</button>
          </form>
        ))}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- profiles
export async function ProfilesTab({ me }: { me: Profile }) {
  const profiles = await listProfiles(getDb());
  return (
    <section className="card">
      <div className="card-head">
        <h2>Profiles</h2>
        <Link className="btn btn-primary" href="/add-profile"><Icon name="plus" size={18} /> Add profile</Link>
      </div>
      {profiles.map((p) => (
        <div key={p.id} className="list-row" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 14, padding: '14px 0' }}>
          <Avatar color={p.avatar} symbol={p.symbol} initial={p.initial} size={44} />
          <div style={{ flex: '1 1 220px' }}>
            <strong>{p.name}</strong>
            {p.id === me.id && <span className="pill pill-good" style={{ fontSize: 12, marginLeft: 8 }}>You</span>}
            <div className="muted small">{p.id === me.id ? 'Logged in on this device' : 'Sees only their own budget'}{p.hasPassword ? '' : ' · no password'} · {PALETTE_SWATCHES.find((x) => x.id === p.palette)?.label} colors</div>
          </div>
          {p.id === me.id && (
            <DialogButton label="Change picture" className="btn" title="Change your picture" kicker="Profile">
              <ActionForm action={setAvatarAction} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div><span className="th">Picture</span><AvatarPicker name="symbol" value={me.symbol} color={me.avatar} /></div>
                <div>
                  <span className="th">Color</span>
                  <div role="radiogroup" aria-label="Color" style={{ display: 'flex', gap: 10, marginTop: 8, flexWrap: 'wrap' }}>
                    {AVATAR_COLORS.map((c) => (
                      <label key={c} className="swatch-btn" style={{ background: c }} title={c}><input type="radio" name="color" value={c} defaultChecked={c === me.avatar} className="visually-hidden" /><span className="visually-hidden">{c}</span></label>
                    ))}
                  </div>
                </div>
                <SubmitButton>Save picture</SubmitButton>
              </ActionForm>
            </DialogButton>
          )}
          {p.id === me.id && me.hasPassword && (
            <>
            <DialogButton label="Change password" className="btn" title="Change your password" kicker="Password">
              <ActionForm action={changePasswordAction} resetOnOk style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {label('Current password', <span className="field field-lg"><input type="password" name="current" autoComplete="current-password" required /></span>)}
                {label('New password', <span className="field field-lg"><input type="password" name="next" autoComplete="new-password" minLength={8} required /></span>)}
                {label('Type it again', <span className="field field-lg"><input type="password" name="again" autoComplete="new-password" minLength={8} required /></span>)}
                <p className="muted small" style={{ margin: 0 }}>At least 8 characters. Your other devices will be logged out.</p>
                <div><SubmitButton>Change password</SubmitButton></div>
              </ActionForm>
            </DialogButton>
            <DialogButton label="Remove password" className="btn" title="Remove your password" kicker="Password">
              <ActionForm action={removePasswordAction} closeOnOk style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <p className="muted small" style={{ margin: 0 }}>Anyone on your Wi-Fi who opens the app could then open your profile with one click.</p>
                {label('Current password', <span className="field field-lg"><input type="password" name="current" autoComplete="current-password" required /></span>)}
                <div><SubmitButton>Remove password</SubmitButton></div>
              </ActionForm>
            </DialogButton>
            </>
          )}
          {p.id !== me.id && (
            <DialogButton label="Delete" className="btn" title={`Delete ${p.name}’s profile`} kicker="Delete profile">
              <ActionForm action={deleteProfileAction} closeOnOk style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <input type="hidden" name="id" value={p.id} />
                <div className="alert alert-error">
                  <span>This permanently removes <strong>{p.name}</strong>’s transactions, accounts, goals, bills and statements, and every split and payment between you two. Things {p.name} paid for you stay in your budget as ordinary entries, and what you paid counts in full again. A backup is saved first.</span>
                </div>
                {label(`Type ${p.name} to confirm`, <span className="field field-lg"><input name="confirm" autoComplete="off" required /></span>)}
                {p.hasPassword && label(`${p.name}’s password`, <span className="field field-lg"><input type="password" name="password" autoComplete="off" required /></span>)}
                <div><SubmitButton pendingLabel="Deleting…">Delete {p.name}’s profile</SubmitButton></div>
              </ActionForm>
            </DialogButton>
          )}
          {p.id === me.id && !me.hasPassword && (
            <DialogButton label="Set a password" className="btn" title="Set a password" kicker="Password">
              <ActionForm action={addPasswordAction} closeOnOk style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {label('New password', <span className="field field-lg"><input type="password" name="next" autoComplete="new-password" minLength={8} required /></span>)}
                {label('Type it again', <span className="field field-lg"><input type="password" name="again" autoComplete="new-password" minLength={8} required /></span>)}
                <div><SubmitButton>Set password</SubmitButton></div>
              </ActionForm>
            </DialogButton>
          )}
        </div>
      ))}
      <p className="muted small" style={{ margin: '12px 0 0' }}>
        Forgot a password? Only whoever runs Budgie can reset it, with <code>npm run reset-password</code> from the project folder. Other profiles can’t, so your budget stays yours.
      </p>
    </section>
  );
}

// ---------------------------------------------------------------- data
export function DataTab({ dbPath, backups, hosted }: { dbPath: string; backups: string[]; hosted: boolean }) {
  const key = (name: string) => (process.env[name] ? true : false);
  return (
    <div className="row" style={{ alignItems: 'flex-start' }}>
      <section className="card" style={{ flex: '1 1 380px', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div>
          <h2>Import from a Budget spreadsheet</h2>
          <p className="sub">Safe to repeat: rows already here are skipped, and anything you changed in the app is kept.</p>
        </div>
        <ImportForm />
      </section>
      <div style={{ flex: '1 1 340px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2>Your data</h2>
          {hosted ? (
            <div className="list-row" style={{ paddingTop: 12 }}>
              <strong>Download my data</strong>
              <div className="muted small" style={{ margin: '2px 0 8px' }}>Everything in your profile as one file: settings, transactions, bills, goals and shared items. Your password is never included.</div>
              <a className="btn" href="/api/export-data"><Icon name="download" size={18} /> Download my data</a>
            </div>
          ) : (
            <div className="list-row" style={{ paddingTop: 12 }}>
              <strong>Back up</strong>
              <div className="muted small" style={{ margin: '2px 0 8px' }}>{backups.length ? `Last backup: ${backups[0]}` : 'No backups yet.'} Copies are saved on this computer, next to the database.</div>
              <ActionForm action={backupAction}><SubmitButton className="btn" pendingLabel="Backing up…">Back up now</SubmitButton></ActionForm>
            </div>
          )}
          <div className="list-row" style={{ paddingTop: 12 }}>
            <strong>Export</strong>
            <div className="muted small" style={{ margin: '2px 0 8px' }}>All your transactions as a CSV file you can open in a spreadsheet.</div>
            <a className="btn" href="/api/export"><Icon name="download" size={18} /> Export CSV</a>
          </div>
          <p className="muted small" style={{ margin: 0 }}>{hosted ? 'Your data is stored in Budgie’s hosted database. Whoever runs Budgie keeps full backups with npm run backup:turso.' : <>Everything lives in one file: <code style={{ wordBreak: 'break-all' }}>{dbPath}</code></>}</p>
        </section>
        <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h2>AI services</h2>
          {[['Claude (Anthropic)', 'Will read statement PDFs', key('ANTHROPIC_API_KEY')], ['Gemini (Google)', 'Will answer questions and write summaries', key('GEMINI_API_KEY')]].map(([name, use, set]) => (
            <div key={name as string} className="list-row" style={{ paddingTop: 10, display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
              <div><strong>{name as string}</strong><div className="muted small">{use as string}</div></div>
              <span className={`pill ${set ? 'pill-good' : 'pill-plain'}`}>{set ? 'Key set' : 'Not set up yet'}</span>
            </div>
          ))}
          <p className="muted small" style={{ margin: 0 }}>These arrive with the statement import and the Ask page. Keys are set in <code>.env.local</code> (or in your host’s settings), never in the database.</p>
        </section>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- rules
export async function RulesTab({ me }: { me: Profile }) {
  const db = getDb();
  const rules = await listRules(db, me.id);
  const cats = await listCategories(db, me.id);
  const others = (await listProfiles(db)).filter((p) => p.id !== me.id);
  const nameOf = (id: number | null | undefined) => others.find((o) => o.id === id)?.name;
  return (
    <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <p className="muted" style={{ margin: 0, fontSize: 14, maxWidth: 640 }}>When you import statements, a rule wins over Claude’s guess. If a statement line contains the text, it gets the category you choose. Capital letters and extra spaces don’t matter.</p>
      <ActionForm action={addRuleAction} resetOnOk style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
        <label style={{ flex: '1 1 200px', display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span className="th">Statement line contains</span>
          <span className="field" style={{ minHeight: 44 }}><input name="contains" placeholder="For example: SPOTIFY" autoComplete="off" required /></span>
        </label>
        <div style={{ flex: '2 1 320px', display: 'flex' }}><CategoryPicker categories={cats} /></div>
        {others.length > 0 && (
          <label style={{ flex: '1 1 180px', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="th">Split equally with</span>
            <span className="field field-select" style={{ minHeight: 44 }}><select name="splitWith" defaultValue=""><option value="">No one</option>{others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></span>
          </label>
        )}
        <SubmitButton pendingLabel="Adding…">Add rule</SubmitButton>
      </ActionForm>
      <div className="scroll"><div style={{ minWidth: 560 }}>
        <div className="th" style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.5fr) minmax(0,1fr) minmax(0,1fr) 90px', gap: 12, padding: '12px 0' }}>
          <span>Contains</span><span>Category</span><span>Subcategory</span><span />
        </div>
        {rules.length === 0 && <p className="muted list-row" style={{ margin: 0, padding: '16px 0' }}>No rules yet.</p>}
        {rules.map((r) => (
          <div key={r.id} className="list-row" style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.5fr) minmax(0,1fr) minmax(0,1fr) 90px', gap: 12, alignItems: 'center', padding: '10px 0' }}>
            <code>{r.contains}</code><span>{r.grp}</span><span>{r.sub || '–'}{nameOf(r.splitWithId) && <span className="pill pill-good" style={{ fontSize: 12, marginLeft: 8 }}>Split with {nameOf(r.splitWithId)}</span>}</span>
            <form action={deleteRuleAction} className="right"><input type="hidden" name="id" value={r.id} /><button className="btn btn-sm" type="submit" aria-label={`Delete rule ${r.contains}`}>Delete</button></form>
          </div>
        ))}
      </div></div>
    </section>
  );
}
