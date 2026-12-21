import React, { useEffect, useState } from 'react';
import { NuqtaIcon } from './NuqtaIcon';
import { ProviderLogo } from './ProviderLogo';
import { GoogleCalendarCard } from './integrations/GoogleCalendarCard';
import { useGoogleCalendarStore } from '../store/googleCalendarStore';

type Provider = { id: string; name: string; detail: string; glyph: string; tone: string; scopes: string[] };
type LinkState = { connected: boolean; inbound: boolean; outbound: boolean; synced: string };
const providers: Provider[] = [
  { id: 'todoist', name: 'Todoist', detail: 'Tasks, projects & due dates', glyph: '✓', tone: 'todoist', scopes: ['Read tasks and project lists', 'Create tasks from NUQTA captures', 'Sync completion and due dates'] },
  { id: 'notion', name: 'Notion', detail: 'Tasks, databases & knowledge', glyph: 'N', tone: 'notion', scopes: ['Read selected databases', 'Create pages and task entries', 'Sync status and properties'] },
  { id: 'outlook', name: 'Microsoft Outlook', detail: 'Calendar & Microsoft To Do', glyph: '▦', tone: 'outlook', scopes: ['Read selected calendars and tasks', 'Create NUQTA events and tasks', 'Sync changes in both directions'] },
  { id: 'ticktick', name: 'TickTick', detail: 'Tasks, habits & calendar', glyph: '✓', tone: 'ticktick', scopes: ['Read task lists and schedules', 'Create tasks from NUQTA', 'Sync completion status'] },
  { id: 'trello', name: 'Trello', detail: 'Boards, cards & workflows', glyph: '▰', tone: 'trello', scopes: ['Read selected boards and cards', 'Create cards from NUQTA tasks', 'Sync card status and due dates'] }
];
const key = 'nuqta_productivity_connections_demo_v1';
const initial = (): Record<string, LinkState> => Object.fromEntries(providers.map(p => [p.id, { connected: false, inbound: true, outbound: true, synced: '' }]));

export const ProductivityConnectionsSettings: React.FC<{ isAr: boolean }> = ({ isAr }) => {
  const [links, setLinks] = useState<Record<string, LinkState>>(initial);
  const [selected, setSelected] = useState<Provider | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const googleConnected = useGoogleCalendarStore((state) => state.status === 'connected' || state.status === 'syncing');
  useEffect(() => { try { const saved = localStorage.getItem(key); if (saved) setLinks({ ...initial(), ...JSON.parse(saved) }); } catch { /* demo starts clean */ } }, []);
  const save = (next: Record<string, LinkState>) => { setLinks(next); try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* keep in memory */ } };
  const count = providers.filter(p => links[p.id]?.connected).length + (googleConnected ? 1 : 0);
  const authorize = () => {
    if (!selected) return;
    save({ ...links, [selected.id]: { ...links[selected.id], connected: true, synced: isAr ? 'تم الربط الآن' : 'Just connected' } });
    setNotice((isAr ? 'تم ربط ' : 'Demo-connected ') + selected.name + (isAr ? ' في وضع العرض.' : ' in preview mode.'));
    setSelected(null);
  };
  const toggle = (id: string, field: 'inbound' | 'outbound') => save({ ...links, [id]: { ...links[id], [field]: !links[id][field] } });
  const sync = (id: string) => { setBusy(id); window.setTimeout(() => { save({ ...links, [id]: { ...links[id], synced: isAr ? 'تمت المزامنة للتو' : 'Synced just now' } }); setBusy(null); setNotice(isAr ? 'اكتملت محاكاة المزامنة ثنائية الاتجاه.' : 'Demo two-way sync completed.'); }, 750); };
  return <section className="panel settings-section productivity-connections">
    <div className="pc-head"><div><div className="pc-kicker"><span/> NUQTA CONNECT</div><h2>{isAr ? 'اتصالات تطبيقات الإنتاجية' : 'Productivity Connections'}</h2><p>{isAr ? 'اربط أدواتك اليومية بنقطة. تقويم Google استيراد حقيقي للقراءة فقط، وبقية التطبيقات معاينات محلية.' : 'Connect your everyday tools to NUQTA. Google Calendar is a real read-only import; the other integrations are local previews.'}</p></div><div className="pc-count"><strong>{String(count).padStart(2,'0')}</strong><span>{isAr ? 'متصل' : 'connected'}</span></div></div>
    <div className="pc-flow"><div className="pc-flow-node"><span>•</span><div><strong>NUQTA</strong><small>{isAr ? 'مركز حياتك' : 'Your life hub'}</small></div></div><div className="pc-flow-arrows"><b>↔</b><small>{isAr ? 'وصول محدّد' : 'SCOPED ACCESS'}</small></div><div className="pc-flow-node"><span>↗</span><div><strong>{isAr ? 'تطبيقاتك' : 'Your apps'}</strong><small>{isAr ? 'حساباتك وخدماتك' : 'Accounts & services'}</small></div></div></div>
    <div className="pc-toolbar"><div><strong>{isAr ? 'التطبيقات المتاحة' : 'Available integrations'}</strong><span>{isAr ? 'اختر الخدمات التي تريد ربطها' : 'Choose the services you want to connect'}</span></div><span className="pc-security"><NuqtaIcon name="lock" className="w-3.5 h-3.5"/>{isAr ? 'صلاحيات محددة' : 'Scoped access'}</span></div>
    <div className="pc-grid"><GoogleCalendarCard isAr={isAr} />{providers.map(p => { const c = links[p.id] || { connected:false, inbound:true, outbound:true, synced:'' }; return <article className={'pc-card ' + (c.connected ? 'connected' : '')} key={p.id}>
      <div className="pc-card-top"><ProviderLogo provider={p.id} className={'pc-provider-logo ' + p.tone}/><div className="pc-provider-copy"><strong>{p.name}</strong><small>{p.detail}</small></div>{c.connected && <span className="pc-status"><i/>{isAr ? 'متصل' : 'Connected'}</span>}</div>
      <div className="pc-card-flow"><span>NUQTA</span><b>↔</b><span>{p.name.split(' ')[0]}</span></div>
      {c.connected ? <><div className="pc-sync-settings"><label><span><b>↓</b>{isAr ? 'استقبال من التطبيق' : 'Receive from app'}</span><input type="checkbox" checked={c.inbound} onChange={() => toggle(p.id,'inbound')}/></label><label><span><b>↑</b>{isAr ? 'إرسال من نقطة' : 'Send from NUQTA'}</span><input type="checkbox" checked={c.outbound} onChange={() => toggle(p.id,'outbound')}/></label></div><div className="pc-card-bottom"><small>{c.synced || (isAr ? 'لم تتم المزامنة بعد' : 'Not synced yet')}</small><button type="button" disabled={busy===p.id || (!c.inbound && !c.outbound)} onClick={() => sync(p.id)}>{busy===p.id ? (isAr?'جارٍ...':'Syncing…') : <><NuqtaIcon name="repeat" className="w-3.5 h-3.5"/>{isAr?'زامن الآن':'Sync now'}</>}</button></div><button type="button" className="pc-disconnect" onClick={() => { save({ ...links, [p.id]: { ...c, connected:false, synced:'' } }); setNotice((isAr?'تم فصل ':'Disconnected ') + p.name); }}>{isAr ? 'فصل الاتصال' : 'Disconnect'}</button></> : <div className="pc-connect-row"><p>{isAr ? 'ربط مع صلاحيات وصول محددة.' : 'Connect with carefully scoped access.'}</p><button type="button" onClick={() => setSelected(p)}>{isAr ? 'ربط الحساب' : 'Connect'} <NuqtaIcon name="arrow" className="w-3.5 h-3.5"/></button></div>}
    </article>; })}</div>
    <div className="pc-demo-note"><NuqtaIcon name="lock" className="w-4 h-4"/><div><strong>{isAr ? 'Google Calendar حقيقي للقراءة فقط؛ البقية معاينات' : 'Google Calendar is live and read-only; the rest are previews'}</strong><p>{isAr ? 'عند ضبط VITE_GOOGLE_CLIENT_ID، يستخدم تقويم Google تسجيل الدخول الرسمي ويستورد الأحداث للقراءة فقط. لا تكتب نقطة أي شيء في حسابك. بطاقات المزودين الأخرى تبقى محاكاة محلية ولا تنقل بيانات حقيقية.' : 'When VITE_GOOGLE_CLIENT_ID is configured, Google Calendar uses the official sign-in and imports events read-only. NUQTA never writes to your Google account. The other provider cards remain local simulations and transfer no real data.'}</p></div></div>
    {notice && <div className="pc-notice" role="status"><span>✓</span>{notice}<button type="button" onClick={() => setNotice('')} aria-label="Dismiss">×</button></div>}
    {selected && <div className="pc-modal-backdrop" onClick={() => setSelected(null)}><div className="pc-consent-modal" role="dialog" aria-modal="true" aria-label={isAr?'مراجعة صلاحيات الربط':'Review connection permissions'} onClick={e => e.stopPropagation()}><div className="pc-modal-top"><ProviderLogo provider={selected.id} className={'pc-provider-logo ' + selected.tone}/><button type="button" onClick={() => setSelected(null)} aria-label={isAr?'إغلاق':'Close'}>×</button></div><span className="pc-kicker">{isAr ? 'طلب ربط تجريبي' : 'DEMO AUTH REQUEST'}</span><h3>{isAr ? 'ربط ' + selected.name + ' بنقطة' : 'Connect ' + selected.name + ' to NUQTA'}</h3><p>{isAr ? 'راجع الصلاحيات التي سيحتاجها الربط الحقيقي:' : 'Review the permissions the real integration would request:'}</p><ul>{selected.scopes.map(scope => <li key={scope}><NuqtaIcon name="check" className="w-4 h-4"/>{scope}</li>)}</ul><div className="pc-modal-warning"><NuqtaIcon name="compass" className="w-4 h-4"/>{isAr ? 'هذه شاشة موافقة تجريبية وليست صفحة تسجيل دخول رسمية.' : 'This is a demo consent screen, not the provider’s official sign-in.'}</div><div className="pc-modal-actions"><button type="button" onClick={() => setSelected(null)}>{isAr?'إلغاء':'Cancel'}</button><button type="button" onClick={authorize}>{isAr?'محاكاة الموافقة':'Simulate authorization'} <NuqtaIcon name="arrow" className="w-4 h-4"/></button></div></div></div>}
  </section>;
};
