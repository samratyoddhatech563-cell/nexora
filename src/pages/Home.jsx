import { useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { useLang } from '../lib/i18n';
import { errText, fmtDate, APP_STATUS, ORG_STATUS, ROLE, MEMBER_STATUS } from '../lib/util';
import { Avatar, Badge, Button, Card, Empty, Loading, Modal, Notice, StatusBadge, Textarea, useAsync, useToast } from '../components/ui';

export default function Home() {
  const { user, profile } = useAuth();
  const { lang, T } = useLang();
  const toast = useToast();
  const [respond, setRespond] = useState(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const orgs = useAsync(async () => {
    const { data, error } = await supabase.from('organization_members')
      .select('id, role, designation, member_code, status, organizations(id, name, org_code, logo_url, org_type, status)')
      .eq('user_id', user.id).neq('status', 'removed').order('joined_at', { ascending: false });
    if (error) throw error;
    return data;
  }, [user.id]);

  const apps = useAsync(async () => {
    const { data, error } = await supabase.rpc('my_applications');
    if (error) throw error;
    return data.filter((a) => a.status !== 'approved');
  }, [user.id]);

  async function withdraw(a) {
    if (!window.confirm(T('क्या आप यह आवेदन वापस लेना चाहते हैं?', 'Withdraw this application?'))) return;
    const { error } = await supabase.rpc('withdraw_application', { p_id: a.id });
    if (error) return toast(errText(error, lang), 'err');
    toast(T('आवेदन वापस ले लिया गया', 'Application withdrawn'));
    apps.reload();
  }

  async function sendResponse() {
    setBusy(true);
    const { error } = await supabase.rpc('respond_application', { p_id: respond.id, p_message: msg });
    setBusy(false);
    if (error) return toast(errText(error, lang), 'err');
    toast(T('जानकारी भेज दी गई', 'Information sent'));
    setRespond(null); setMsg(''); apps.reload();
  }

  const incomplete = profile && (!profile.photo_url || !profile.state || !profile.district);

  return (
    <div className="grid gap-6">
      <div>
        <p className="text-muted">{T('नमस्ते', 'Hello')},</p>
        <h1 className="text-3xl font-extrabold leading-tight">{profile?.full_name || user.email}</h1>
      </div>

      {incomplete && (
        <Notice color="brand" title={T('अपनी प्रोफाइल पूरी करें', 'Complete your profile')}>
          {T('फोटो, राज्य और ज़िला भरें। यही जानकारी आपके ID कार्ड पर छपेगी।', 'Add your photo, state and district. This appears on your ID card.')}{' '}
          <Link to="/profile" className="font-bold underline">{T('प्रोफाइल खोलें', 'Open profile')}</Link>
        </Notice>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <Link to="/create-org" className="group rounded-2xl bg-brand p-5 text-white transition hover:bg-brand-dark">
          <p className="text-xl font-extrabold">{T('नई संस्था बनाएँ', 'Create an organization')}</p>
          <p className="mt-1 text-white/80">{T('अपनी संस्था रजिस्टर करें और Organization ID पाएँ', 'Register your organization and get an Organization ID')}</p>
        </Link>
        <Link to="/join" className="rounded-2xl border-2 border-brand bg-white p-5 transition hover:bg-brand-soft">
          <p className="text-xl font-extrabold text-brand">{T('संस्था से जुड़ें', 'Join an organization')}</p>
          <p className="mt-1 text-muted">{T('Organization ID या आमंत्रण कोड से आवेदन करें', 'Apply with an Organization ID or invite code')}</p>
        </Link>
      </div>

      <section>
        <h2 className="mb-3 text-xl font-bold">{T('मेरी संस्थाएँ', 'My organizations')}</h2>
        {orgs.loading ? <Loading /> : orgs.data?.length ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {orgs.data.map((m) => (
              <Link key={m.id} to={`/org/${m.organizations.id}`}>
                <Card className="flex items-center gap-3 transition hover:border-brand">
                  <Avatar src={m.organizations.logo_url} name={m.organizations.name} size={52} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-lg font-bold">{m.organizations.name}</p>
                    <p className="text-sm text-muted">{m.organizations.org_code} · {m.designation || '—'}</p>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      <StatusBadge map={ROLE} value={m.role} />
                      {m.status !== 'active' && <StatusBadge map={MEMBER_STATUS} value={m.status} />}
                      {m.organizations.status !== 'verified' && <StatusBadge map={ORG_STATUS} value={m.organizations.status} />}
                    </div>
                  </div>
                </Card>
              </Link>
            ))}
          </div>
        ) : (
          <Empty title={T('आप अभी किसी संस्था से नहीं जुड़े हैं', 'You are not part of any organization yet')}>
            {T('ऊपर से नई संस्था बनाइए या किसी संस्था की ID से जुड़िए।', 'Create one above or join with an Organization ID.')}
          </Empty>
        )}
      </section>

      {apps.data?.length > 0 && (
        <section>
          <h2 className="mb-3 text-xl font-bold">{T('मेरे आवेदन', 'My applications')}</h2>
          <div className="grid gap-3">
            {apps.data.map((a) => (
              <Card key={a.id}>
                <div className="flex items-start gap-3">
                  <Avatar src={a.org_logo} name={a.org_name} size={44} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-bold">{a.org_name}</p>
                      <StatusBadge map={APP_STATUS} value={a.status} />
                    </div>
                    <p className="text-sm text-muted">
                      {T('आवेदन संख्या', 'Application no.')} <b className="text-ink">{a.application_no}</b> · {fmtDate(a.created_at)}
                    </p>
                    {a.admin_note && <p className="mt-2 rounded-xl bg-canvas px-3 py-2 text-sm"><b>{T('एडमिन का संदेश', 'Admin note')}:</b> {a.admin_note}</p>}
                  </div>
                </div>
                {(a.status === 'pending' || a.status === 'more_info_required') && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {a.status === 'more_info_required' && (
                      <Button size="sm" onClick={() => setRespond(a)}>{T('जानकारी भेजें', 'Send information')}</Button>
                    )}
                    <Button size="sm" variant="outline" onClick={() => withdraw(a)}>{T('आवेदन वापस लें', 'Withdraw')}</Button>
                  </div>
                )}
              </Card>
            ))}
          </div>
          <p className="mt-2 text-sm text-muted">
            {T('मंज़ूरी मिलने तक आप संस्था के निजी ग्रुप, सदस्य सूची और दस्तावेज़ नहीं देख सकेंगे।', 'Until approved, you cannot see the organization’s private groups, member list or documents.')}
          </p>
        </section>
      )}

      {profile?.is_super_admin && (
        <Link to="/super"><Card className="flex items-center justify-between hover:border-brand">
          <span className="font-bold">{T('सुपर एडमिन पैनल', 'Super admin panel')}</span><Badge color="brand">Super Admin</Badge>
        </Card></Link>
      )}

      <Modal open={!!respond} onClose={() => setRespond(null)} title={T('माँगी गई जानकारी भेजें', 'Send requested information')}>
        {respond?.admin_note && <Notice>{respond.admin_note}</Notice>}
        <Textarea className="mt-3" value={msg} onChange={(e) => setMsg(e.target.value)} placeholder={T('अपना जवाब लिखें…', 'Write your reply…')} />
        <p className="mt-2 text-sm text-muted">{T('फोटो या प्रोफाइल बदलनी हो तो पहले प्रोफाइल में बदलें।', 'To change your photo or details, update your profile first.')}</p>
        <Button className="mt-4 w-full" busy={busy} disabled={!msg.trim()} onClick={sendResponse}>{T('भेजें', 'Send')}</Button>
      </Modal>
    </div>
  );
}
