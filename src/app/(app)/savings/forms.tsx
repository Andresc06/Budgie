'use client';

import { ActionForm, SubmitButton } from '@/components/ActionForm';
import { deleteGoalAction, saveBalancesAction, saveCountUnspentAction, saveGoalAction, saveOpeningAction, saveTargetAction } from './actions';

const field = (label: string, input: React.ReactNode, basis = 160) => (
  <label style={{ flex: `1 1 ${basis}px`, display: 'flex', flexDirection: 'column', gap: 6 }}><span className="th">{label}</span>{input}</label>
);
const money = (name: string, value: string, placeholder = 'Optional') => (
  <span className="field"><span className="muted">$</span><input name={name} inputMode="decimal" defaultValue={value} placeholder={placeholder} className="num" /></span>
);

export interface GoalValues { id?: number; name: string; target: string; starting: string; monthly: string; notes: string }

export function GoalForm({ goal }: { goal: GoalValues }) {
  const isNew = goal.id === undefined;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <ActionForm action={saveGoalAction} closeOnOk resetOnOk={isNew} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {!isNew && <input type="hidden" name="id" value={goal.id} />}
        {field('Name', <span className="field field-lg"><input name="name" defaultValue={goal.name} placeholder="For example: Emergency fund" autoComplete="off" required /></span>, 200)}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
          {field('Goal amount', money('target', goal.target))}
          {field('Already saved', money('starting', goal.starting, '0.00'))}
          {field('Plan to add each month', money('monthly', goal.monthly))}
        </div>
        {field('Notes', <span className="field"><input name="notes" defaultValue={goal.notes} placeholder="Optional" autoComplete="off" /></span>, 200)}
        <p className="muted small" style={{ margin: 0 }}>Money you put in this goal is any <strong>Savings</strong> transaction with the same name. Renaming keeps what you’ve already saved.</p>
        <div><SubmitButton>{isNew ? 'Add goal' : 'Save goal'}</SubmitButton></div>
      </ActionForm>
      {!isNew && (
        <ActionForm action={deleteGoalAction} closeOnOk style={{ borderTop: '1px solid var(--rule)', paddingTop: 14 }}>
          <input type="hidden" name="id" value={goal.id} />
          <p className="muted small" style={{ margin: '0 0 8px' }}>Removing the goal keeps its transactions; you just stop tracking progress.</p>
          <SubmitButton className="btn btn-sm" pendingLabel="Removing…">Remove goal</SubmitButton>
        </ActionForm>
      )}
    </div>
  );
}

export function BalancesForm({ accounts, today }: { accounts: { id: number; name: string; kind: string; current: string }[]; today: string }) {
  return (
    <ActionForm action={saveBalancesAction} closeOnOk style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <input type="hidden" name="ids" value={accounts.map((a) => a.id).join(',')} />
      {field('As of', <span className="field"><input type="date" name="date" defaultValue={today} required /></span>, 180)}
      <div>
        {accounts.map((a) => (
          <label key={a.id} className="list-row" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '8px 0' }}>
            <span>{a.name} <span className="muted small">· {a.kind}</span></span>
            <span className="field money-in"><span className="muted">$</span><input name={`b${a.id}`} inputMode="decimal" defaultValue={a.current} className="num" aria-label={`Balance of ${a.name}`} /></span>
          </label>
        ))}
      </div>
      <p className="muted small" style={{ margin: 0 }}>For a credit card, type what you owe. Statements you add on the Import page fill in your cards automatically. Leave a box empty to skip it.</p>
      <div><SubmitButton>Save balances</SubmitButton></div>
    </ActionForm>
  );
}

export function TargetForm({ pct }: { pct: number }) {
  return (
    <ActionForm action={saveTargetAction} hideMessage style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
      <label className="small muted" htmlFor="pct">Savings target</label>
      <span className="field money-in" style={{ width: 90 }}><input id="pct" name="pct" inputMode="numeric" defaultValue={String(pct)} className="num" aria-label="Savings target percent" /><span className="muted">%</span></span>
      <SubmitButton className="btn btn-sm" pendingLabel="Saving…">Save</SubmitButton>
    </ActionForm>
  );
}

export function OpeningForm({ amount, month }: { amount: string; month: string }) {
  return (
    <ActionForm action={saveOpeningAction} closeOnOk style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
        {field('Balance you started with', money('amount', amount, '0.00'))}
        {field('In the month of', <span className="field"><input type="month" name="month" defaultValue={month} required /></span>, 180)}
      </div>
      <p className="muted small" style={{ margin: 0 }}>This is the “Rollover” your sheet began the year with. From that month on, whatever you don’t spend carries into the next month. Leave the amount empty to turn the rollover off.</p>
      <div><SubmitButton>Save</SubmitButton></div>
    </ActionForm>
  );
}

export function CountUnspentForm({ on }: { on: boolean }) {
  return (
    <ActionForm action={saveCountUnspentAction} hideMessage>
      <input type="hidden" name="on" value={on ? '0' : '1'} />
      <SubmitButton className="btn btn-sm" pendingLabel="Saving…">{on ? 'Count only recorded savings' : 'Count money not spent as saved'}</SubmitButton>
    </ActionForm>
  );
}
