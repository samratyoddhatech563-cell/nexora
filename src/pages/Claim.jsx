import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { useLang } from '../lib/i18n';
import { errText } from '../lib/util';
import { Button, Card, Field, Input, PageTitle, useToast } from '../components/ui';

// One-time page for the platform owner to become Super Admin with a private code.
export default function Claim() {
  const { refreshProfile } = useAuth();
  const { lang, T } = useLang();
  const toast = useToast();
  const nav = useNavigate();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  async function claim(e) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.rpc('claim_super_admin', { p_code: code });
    setBusy(false);
    if (error) return toast(errText(error, lang), 'err');
    await refreshProfile();
    toast(T('आप अब सुपर एडमिन हैं', 'You are now Super Admin'));
    nav('/super');
  }

  return (
    <form onSubmit={claim} className="mx-auto max-w-md">
      <PageTitle title={T('सुपर एडमिन सक्रिय करें', 'Activate Super Admin')} />
      <Card className="grid gap-4">
        <Field label={T('गुप्त कोड', 'Secret code')}><Input value={code} onChange={(e) => setCode(e.target.value)} required autoComplete="off" /></Field>
        <Button type="submit" busy={busy}>{T('सक्रिय करें', 'Activate')}</Button>
      </Card>
    </form>
  );
}
