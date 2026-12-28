// Farm owner: the farm's Nkukɔ Fie Pro licence — current plan, renew by MoMo/card (Paystack), payment history.
import { useCallback, useEffect, useState } from 'react';
import { KeyRound, CheckCircle2, Loader2, Receipt, Infinity as InfinityIcon } from 'lucide-react';
import { PageHeader, Card, CardHeader, Button, Badge, DataTable, toast } from '../../components/ui';
import LegalLinks from '../../components/LegalLinks';
import { useLicence } from '../../components/ControlBanners';
import { PLANS, priceOf } from '../../lib/control';
import { callFn } from '../../lib/edge';
import { openCheckout, watchPayment } from '../../lib/paystack';
import { refresh } from '../live/useLive';
import { supabase } from '../../data/supabase';
import { LIVE } from '../../config';
import { money, fmtDate, fmtDateTime } from '../../lib/format';

const STATE = { ok: ['Active', 'green'], due: ['Ending soon', 'gold'], grace: ['Ended — grace days', 'red'], locked: ['Ended — read-only', 'red'] };

export default function Licence() {
  const lic = useLicence();
  const { business: b, settings: s } = lic;
  const [paying, setPaying] = useState(null);
  const [history, setHistory] = useState([]);
  const load = useCallback(async () => {
    if (!b?.id || !LIVE) return;
    const { data } = await supabase.from('licence_payments').select('*').eq('business_id', b.id).order('at', { ascending: false }).limit(50);
    setHistory(data || []);
  }, [b?.id]);
  useEffect(() => {
    load();
  }, [load]);

  const pay = async (plan) => {
    if (!LIVE) return toast.info('Demo', `In the real app this opens Paystack to pay the ${PLANS[plan].label.toLowerCase()} licence by MoMo or card.`);
    setPaying(plan);
    try {
      const r = await callFn('pay', { action: 'licence', plan });
      openCheckout(r.url);
      toast.info('Finish paying on the Paystack page', 'This page updates by itself when the payment is confirmed.');
      watchPayment(r.reference, (res) => {
        setPaying(null);
        if (res.status === 'success') {
          toast.success('Licence renewed', `Thank you! ${PLANS[plan].label} plan is active.`);
          refresh();
          load();
        } else if (res.status === 'failed') toast.error('Payment failed', 'Nothing was charged. Try again.');
      });
    } catch (e) {
      setPaying(null);
      toast.error('Could not start payment', e.message);
    }
  };

  if (!b) return null;
  const [label, tone] = STATE[lic.state] || STATE.ok;
  return (
    <div>
      <PageHeader title="Licence" subtitle="Your Nkukɔ Fie Pro plan and payments" />
      <div className="grid gap-6 xl:grid-cols-[1fr_1.4fr]">
        <Card>
          <CardHeader title={PLANS[b.plan]?.label || b.plan} subtitle={b.plan === 'lifetime' ? 'Paid once — never ends' : b.licence_until ? `${lic.state === 'locked' || lic.state === 'grace' ? 'Ended' : 'Valid until'} ${fmtDate(b.licence_until)}` : 'No end date'} icon={KeyRound} action={<Badge tone={tone}>{lic.off ? 'Active' : label}</Badge>} />
          <div className="space-y-2 p-5 text-sm text-slate-600 dark:text-slate-300">
            {lic.state === 'locked' && <p className="rounded-xl bg-red-50 p-3 text-red-800 dark:bg-red-500/10 dark:text-red-200">The farm is <b>read-only</b>: everyone can still see the records, but nothing can be added or changed until you renew.</p>}
            {lic.state === 'grace' && <p className="rounded-xl bg-red-50 p-3 text-red-800 dark:bg-red-500/10 dark:text-red-200">Your licence has ended. Everything still works for <b>{lic.left} more day{lic.left === 1 ? '' : 's'}</b>.</p>}
            <p>Paying early adds the new time to the end of your current licence — you never lose days.</p>
            <p>Questions or paying in cash? Contact the Nkukɔ Fie Pro team; they can record your payment.</p>
            <LegalLinks prefix="See the " />
          </div>
        </Card>
        <div className="grid gap-4 sm:grid-cols-3">
          {['monthly', 'yearly', 'lifetime'].map((p) => {
            const price = priceOf(b, s, p);
            const yearly = p === 'yearly' && priceOf(b, s, 'monthly') ? Math.round((1 - price / (priceOf(b, s, 'monthly') * 12)) * 100) : 0;
            return (
              <Card key={p} className={`flex flex-col p-5 ${b.plan === p ? 'ring-2 ring-brand-600' : ''}`}>
                <p className="flex items-center gap-1.5 font-bold">{p === 'lifetime' && <InfinityIcon className="h-4 w-4" />}{PLANS[p].label}</p>
                <p className="mt-2 text-2xl font-extrabold text-brand-800 dark:text-white">{price ? money(price) : '—'}</p>
                <p className="text-xs text-slate-500">{p === 'lifetime' ? 'one payment' : `per ${PLANS[p].per}`}{yearly > 0 ? ` · save ${yearly}%` : ''}</p>
                {b.plan === p && <p className="mt-2 flex items-center gap-1 text-xs font-semibold text-brand-700 dark:text-brand-300"><CheckCircle2 className="h-3.5 w-3.5" /> Your plan</p>}
                <Button className="mt-auto" size="sm" disabled={!price || !!paying || (b.plan === 'lifetime')} onClick={() => pay(p)}>
                  {paying === p ? <><Loader2 className="h-4 w-4 animate-spin" /> Waiting…</> : b.plan === p ? 'Renew' : p === 'lifetime' ? 'Buy lifetime' : `Pay ${PLANS[p].label.toLowerCase()}`}
                </Button>
              </Card>
            );
          })}
        </div>
      </div>
      <div className="mt-6">
        <DataTable
          rows={history}
          search={false}
          toolbar={<span className="flex items-center gap-2 text-sm font-semibold"><Receipt className="h-4 w-4" /> Licence payments</span>}
          columns={[
            { key: 'at', label: 'Date', render: (h) => fmtDateTime(h.at) },
            { key: 'plan', label: 'Plan', render: (h) => PLANS[h.plan]?.label || h.plan },
            { key: 'amount', label: 'Amount', render: (h) => (h.amount ? money(h.amount) : '—') },
            { key: 'method', label: 'Paid by', render: (h) => h.method },
            { key: 'until', label: 'Valid until', render: (h) => (h.plan === 'lifetime' ? 'Forever' : fmtDate(h.until)) },
          ]}
        />
      </div>
    </div>
  );
}
