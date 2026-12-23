import { csvCell, downloadBackupFile, downloadTextFile, restoreBackupFromFile } from '../lib/backupActions';
import { localDateKey } from '../lib/dateKey';
import React, { useState, useEffect, useMemo } from 'react';
import { useNuqtaStore } from '../store/nuqtaStore';
import { NuqtaIcon } from './NuqtaIcon';
import { NuqtaStorageEngine } from '../lib/storage';
import { resetSyncState, deleteEverywhere, isSyncEnabled } from '../lib/sync/lifecycle';
import { NuqtaNotificationEngine, nuqtaAudio } from '../lib/notifications';
import { NuqtaSelect, NuqtaTimePicker } from './ui';
import { useTimeFormat, writeTimeFormat } from '../lib/timeFormat';
import { updateDockPrefs, useDockPrefs } from '../lib/dockPrefs';
import { dialogs } from './ui/dialogController';
import { isCategoryEnabled } from '../lib/notificationEngine';
import { renderNotificationText } from '../lib/notificationMessages';
import { ExtensionsStudiosSettings } from './ExtensionsStudiosSettings';
import { ProductivityConnectionsSettings } from './ProductivityConnectionsSettings';
import { CompanionSettings } from './companion/CompanionSettings';
import type { NotificationCategory } from '../types';

/** The categories a user can switch. `reminder` is a system alias, not a choice. */
const NOTIFICATION_CATEGORIES: NotificationCategory[] = [
  'task',
  'habit',
  'goal',
  'focus',
  'health',
  'finance',
  'system'
];

const ACCENT_PRESETS = [
  { name: { ar: 'أخضر', en: 'Green' }, color: '#269f70' },
  { name: { ar: 'أزرق', en: 'Blue' }, color: '#2878c7' },
  { name: { ar: 'بنفسجي', en: 'Violet' }, color: '#7758d6' },
  { name: { ar: 'وردي', en: 'Rose' }, color: '#d24e7c' },
  { name: { ar: 'برتقالي', en: 'Amber' }, color: '#d88825' },
  { name: { ar: 'فيروزي', en: 'Teal' }, color: '#238f8b' }
];

const CATEGORY_LABEL: Record<NotificationCategory, { ar: string; en: string }> = {
  task: { ar: 'المهام', en: 'Tasks' },
  habit: { ar: 'العادات', en: 'Habits' },
  goal: { ar: 'الأهداف', en: 'Goals' },
  focus: { ar: 'التركيز', en: 'Focus sessions' },
  health: { ar: 'الصحة', en: 'Health' },
  finance: { ar: 'المال', en: 'Money' },
  system: { ar: 'النظام', en: 'System' },
  reminder: { ar: 'تذكير', en: 'Reminder' }
};

export const ProfileView: React.FC = () => {
  const {
    profile,
    updateProfileName,
    updateProfileAvatar,
    setLanguage,
    setTheme,
    updateProfileAccentColor,
    tasks,
    habits,
    goals,
    journalEntries,
    savingsGoals,
    notificationPreferences,
    setNotificationPreferences,
    notify
  } = useNuqtaStore();
  const [importStatus, setImportStatus] = useState<string>('');
  const [notifPermission, setNotifPermission] = useState<NotificationPermission>('default');
  const [notifSupported, setNotifSupported] = useState(true);
  const [nameInput, setNameInput] = useState(profile.name);
  const [nameSaved, setNameSaved] = useState(false);
  const [avatarStatus, setAvatarStatus] = useState('');
  const avatarInputRef = React.useRef<HTMLInputElement>(null);

  useEffect(() => {
    setNotifSupported(NuqtaNotificationEngine.isSupported());
    setNotifPermission(NuqtaNotificationEngine.getPermission());
  }, []);

  useEffect(() => setNameInput(profile.name), [profile.name]);

  const handleRequestPermission = async () => {
    const res = await NuqtaNotificationEngine.requestPermission();
    setNotifPermission(res);
    // Granting permission is the user's intent to use the channel, so switch it on here
    // rather than making them grant and then toggle a second control.
    if (res === 'granted') {
      setNotificationPreferences({ ...notificationPreferences, browser: true });
    }
  };

  const isAr = profile.language === 'ar';
  const timeFormat = useTimeFormat();
  const dockPrefs = useDockPrefs();

  const handleSaveName = (e: React.FormEvent) => {
    e.preventDefault();
    const next = nameInput.trim();
    if (!next) return;
    updateProfileName(next);
    setNameSaved(true);
    window.setTimeout(() => setNameSaved(false), 2200);
  };

  const profileStats = useMemo(
    () => ({
      tasks: tasks.filter((t) => t.status === 'completed').length,
      habits: habits.length,
      goals: goals.filter((g) => g.status === 'active').length,
      journal: journalEntries.length,
      funds: savingsGoals.length
    }),
    [tasks, habits, goals, journalEntries, savingsGoals]
  );

  const avatarInitial = profile.name ? profile.name.charAt(0).toUpperCase() : '';

  const handleAvatarFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setAvatarStatus(isAr ? 'اختار ملف صورة صالح.' : 'Choose a valid image file.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setAvatarStatus(isAr ? 'حجم الصورة لازم يكون أقل من 8 ميجابايت.' : 'Image must be smaller than 8 MB.');
      return;
    }
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('read failed'));
        reader.onload = () => resolve(String(reader.result));
        reader.readAsDataURL(file);
      });
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('image failed'));
        img.src = dataUrl;
      });
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 320 / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
      updateProfileAvatar(canvas.toDataURL('image/jpeg', 0.82));
      setAvatarStatus(isAr ? 'تم حفظ الصورة.' : 'Profile photo saved.');
    } catch {
      setAvatarStatus(isAr ? 'تعذّر تحميل الصورة.' : 'Could not load the image.');
    }
  };


  const handleExportJSON = () => downloadBackupFile('nuqta-backup');

  const handleExportCSV = () => {
    const tasks = NuqtaStorageEngine.getTasks();
    const headers = ['id', 'title', 'status', 'priority', 'dueDate', 'time', 'estimatedMinutes', 'tags'];
    const rows = [headers.map(csvCell).join(',')];
    tasks.forEach((t) => {
      rows.push(
        [t.id, t.title, t.status, t.priority, t.scheduledDate, t.scheduledTime, t.estimatedMinutes, (t.tags || []).join(';')]
          .map(csvCell)
          .join(',')
      );
    });
    downloadTextFile(`nuqta-tasks-${localDateKey()}.csv`, '\uFEFF' + rows.join('\r\n'), 'text/csv;charset=utf-8');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const result = await restoreBackupFromFile(file, isAr, setImportStatus, () =>
      dialogs.confirm({
        tone: 'warning',
        icon: 'restore',
        title: isAr ? 'استبدال كل بياناتك؟' : 'Replace all your data?',
        description: isAr
          ? 'سيتم استبدال كل بياناتك الحالية بمحتوى هذا الملف. سننزّل أولاً نسخة أمان من بياناتك الحالية.'
          : 'This replaces ALL of your current data with the contents of this file. A safety copy of your current data will be downloaded first.',
        confirmLabel: isAr ? 'استعادة' : 'Restore',
        cancelLabel: isAr ? 'إلغاء' : 'Cancel'
      })
    );
    if (result && result.ok) setTimeout(() => window.location.reload(), 1000);
  };

  /*
   * Two genuinely different deletions, kept apart on purpose.
   *
   * "Clear this device" removes the data from this browser only and stops syncing so
   * the device is not silently refilled from the server. "Delete everywhere" is the
   * destructive one: it asks the server to start a new workspace generation, which is
   * the only way other devices can be made to drop their copies too.
   *
   * Merging them into one button would be a lie either way round — one label would
   * promise a global delete it cannot perform, or a local delete that then quietly
   * returns from the server.
   */
  const handleClearThisDevice = async () => {
    const ok = await dialogs.confirm({
      tone: 'danger',
      icon: 'trash',
      title: isAr ? 'مسح بيانات هذا الجهاز؟' : 'Clear data on this device?',
      description: isAr
        ? 'سيتم حذف بيانات نقطة من هذا المتصفح فقط، وستتوقف المزامنة هنا حتى لا تعود البيانات من الخادم. الأجهزة الأخرى لن تتأثر. صدّر نسخة احتياطية أولاً إن أردت الاحتفاظ بها.'
        : 'Deletes NUQTA data from this browser only, and turns sync off here so the data is not pulled back from the server. Other devices are not affected. Export a backup first if you want to keep it.',
      confirmLabel: isAr ? 'امسح هذا الجهاز' : 'Clear this device',
      cancelLabel: isAr ? 'إلغاء' : 'Cancel'
    });
    if (!ok) return;
    const wiped = await NuqtaStorageEngine.wipeAll();
    if (!wiped) {
      await dialogs.alert({
        tone: 'danger',
        title: isAr ? 'لم يتم حذف أي شيء' : 'Nothing was deleted',
        description: isAr
          ? 'تعذّر مسح كل البيانات، ولم يتم حذف شيء. جرّب مجدداً أو امسح بيانات الموقع من إعدادات المتصفح.'
          : 'Not everything could be deleted, so nothing was removed. Try again or clear site data from your browser settings.'
      });
      return;
    }
    // Latch the sync gate: without it this device would reconnect with a zero cursor and
    // pull the whole history back, which is the exact resurrection this feature fixes.
    resetSyncState();
    window.location.reload();
  };

  const handleDeleteEverywhere = async () => {
    const ok = await dialogs.confirm({
      tone: 'danger',
      icon: 'trash',
      title: isAr ? 'حذف البيانات من كل الأجهزة؟' : 'Delete data on every device?',
      description: isAr
        ? 'سيتم حذف كل بيانات نقطة من هذا الجهاز ومن كل جهاز متزامن معه، ولن تعود حتى لو كان أحد الأجهزة غير متصل الآن. لا يمكن التراجع. صدّر نسخة احتياطية أولاً.'
        : 'Deletes all NUQTA data here and on every synced device, and prevents it from coming back even if a device was offline. This cannot be undone. Export a backup first.',
      confirmLabel: isAr ? 'احذف من كل الأجهزة' : 'Delete everywhere',
      cancelLabel: isAr ? 'إلغاء' : 'Cancel'
    });
    if (!ok) return;

    const result = await deleteEverywhere();
    if (!result.ok) {
      await dialogs.alert({
        tone: 'danger',
        title: isAr ? 'لم يُحذف شيء' : 'Nothing was deleted',
        description:
          result.reason === 'sync_not_configured'
            ? isAr
              ? 'المزامنة غير مفعّلة، فلا توجد أجهزة أخرى. استخدم «امسح هذا الجهاز» بدلاً من ذلك.'
              : 'Sync is not enabled, so there are no other devices. Use "Clear this device" instead.'
            : isAr
              ? 'تعذّر الوصول إلى الخادم، فلم يُحذف أي شيء. تحقّق من الاتصال وحاول مجدداً.'
              : 'The server could not be reached, so nothing was deleted. Check the connection and try again.'
      });
      return;
    }
    window.location.reload();
  };

  const handleLoadSample = () => {
    if (NuqtaStorageEngine.loadDemoData()) window.location.reload();
  };

  return (
    <div className="space-y-6" dir={isAr ? 'rtl' : 'ltr'}>
      {/* Page Heading */}
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="line"></span>
            <span>NUQTA / PROFILE</span>
          </div>
          <h1>{isAr ? 'الملف الشخصي' : 'Your Profile'}</h1>
          <p>
            {isAr
              ? 'هويتك، تقدّمك، تفضيلات مساحة العمل، وإدارة بياناتك وخصوصيتك — كلها في مكان واحد.'
              : 'Your identity, progress, workspace preferences, and data — all in one place.'}
          </p>
        </div>
        <div className="heading-actions">
          <button className="btn primary" onClick={handleExportJSON}>
            <span>{isAr ? 'تصدير نسخة احتياطية' : 'Export JSON'}</span>
          </button>
        </div>
      </div>

      <div className="settings-layout">
        {/* Left Column: Identity, Progress, Preferences, Data */}
        <section>
          <div className="panel settings-section">
            <div className="panel-heading">
              <div>
                <h2>{isAr ? 'الملف الشخصي' : 'Your Profile'}</h2>
                <p>{isAr ? 'هويتك وتقدّمك على هذا الجهاز.' : 'Your identity and progress on this device.'}</p>
              </div>
            </div>

            <div className="settings-profile">
              <span className="settings-avatar" style={profile.avatarDataUrl ? { overflow: 'hidden', padding: 0 } : undefined}>
                {profile.avatarDataUrl ? (
                  <img src={profile.avatarDataUrl} alt={isAr ? 'صورة الملف الشخصي' : 'Profile photo'} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : avatarInitial || <NuqtaIcon name="user" className="w-5 h-5" />}
              </span>
              <div>
                <strong>{profile.name || (isAr ? 'المستخدم' : 'User')}</strong>
                <small>{isAr ? 'بيانات محفوظة محلياً وبشكل خاص' : 'Stored locally and privately'}</small>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 mb-4">
              <input ref={avatarInputRef} type="file" accept="image/*" className="sr-only" aria-label={isAr ? 'اختيار صورة' : 'Choose profile photo'} onChange={handleAvatarFile} />
              <button type="button" className="btn secondary" onClick={() => avatarInputRef.current?.click()}>{isAr ? 'اختيار صورة' : 'Choose photo'}</button>
              {profile.avatarDataUrl && <button type="button" className="btn secondary" onClick={() => { updateProfileAvatar(undefined); setAvatarStatus(isAr ? 'تمت إزالة الصورة.' : 'Photo removed.'); }}>{isAr ? 'إزالة الصورة' : 'Remove photo'}</button>}
              {avatarStatus && <small role="status">{avatarStatus}</small>}
            </div>

            <form onSubmit={handleSaveName} className="space-y-3">
              <div className="field">
                <label htmlFor="profile-name-field">{isAr ? 'اسم العرض' : 'Display Name'}</label>
                <input
                  id="profile-name-field"
                  className="input"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  maxLength={60}
                  placeholder={isAr ? 'اكتب اسمك' : 'Enter your name'}
                />
              </div>
              <div className="form-actions">
                <button type="submit" className="btn primary" disabled={!nameInput.trim()}>
                  {nameSaved ? (
                    <span className="inline-flex items-center gap-1.5">
                      <NuqtaIcon name="check" className="w-4 h-4" />
                      {isAr ? 'تم الحفظ' : 'Saved'}
                    </span>
                  ) : isAr ? 'حفظ الاسم' : 'Save Name'}
                </button>
              </div>
            </form>

            <div className="subtle-line"></div>

            <h2>{isAr ? 'تقدّمك' : 'Your Progress'}</h2>
            <p>{isAr ? 'ملخّص لما بنيته على هذا الجهاز.' : 'A snapshot of what you have built on this device.'}</p>
            <div className="review-score">
              <div className="review-metric">
                <strong>{profileStats.tasks}</strong>
                <span>{isAr ? 'مهام مكتملة' : 'Tasks done'}</span>
              </div>
              <div className="review-metric">
                <strong>{profileStats.habits}</strong>
                <span>{isAr ? 'عادات' : 'Habits'}</span>
              </div>
              <div className="review-metric">
                <strong>{profileStats.goals}</strong>
                <span>{isAr ? 'أهداف نشطة' : 'Active goals'}</span>
              </div>
              <div className="review-metric">
                <strong>{profileStats.journal}</strong>
                <span>{isAr ? 'تدوينات' : 'Journal'}</span>
              </div>
              <div className="review-metric">
                <strong>{profileStats.funds}</strong>
                <span>{isAr ? 'صناديق ادخار' : 'Funds'}</span>
              </div>
            </div>
          </div>

          {/* Extensions & Studios: capability management belongs inside Settings. */}
          <ExtensionsStudiosSettings isAr={isAr} />
          <ProductivityConnectionsSettings isAr={isAr} />

          {/* Preferences Section */}
          <div className="panel settings-section">
            <h2>{isAr ? 'التفضيلات والمظهر' : 'Preferences & Theme'}</h2>
            <p>{isAr ? 'اللغة والمظهر والوضع الليلي' : 'Language and appearance settings'}</p>

            <div className="field">
              <label>{isAr ? 'اللغة' : 'Language'}</label>
              <NuqtaSelect value={profile.language} onChange={(e) => setLanguage(e.target.value as any)}>
                <option value="ar">العربية (Arabic)</option>
                <option value="en">English</option>
              </NuqtaSelect>
            </div>

            <div className="field">
              <label>{isAr ? 'تنسيق الوقت' : 'Time format'}</label>
              <NuqtaSelect
                value={timeFormat}
                onChange={(e) => writeTimeFormat(e.target.value as '12h' | '24h')}
              >
                <option value="24h">{isAr ? '٢٤ ساعة (٢١:٤٥)' : '24-hour (21:45)'}</option>
                <option value="12h">{isAr ? '١٢ ساعة (٩:٤٥ م)' : '12-hour (9:45 PM)'}</option>
              </NuqtaSelect>
              <small className="mt-1 block text-[var(--fs-micro)] text-[var(--text-tertiary)]">
                {isAr
                  ? 'يغيّر طريقة عرض الوقت واختياره في كل التطبيق.'
                  : 'Changes how times are shown and picked everywhere.'}
              </small>
            </div>

            <div className="toggle-row">
              <div className="toggle-copy">
                <strong>{isAr ? 'المظهر الداكن' : 'Dark Mode'}</strong>
                <small>
                  {profile.theme === 'dark' ? (isAr ? 'المظهر الداكن مفعّل' : 'Dark mode active') : (isAr ? 'المظهر الفاتح مفعّل' : 'Light mode active')}
                </small>
              </div>
              <button
                type="button"
                className={`btn small ${profile.theme === 'dark' ? 'primary' : 'subtle'}`}
                onClick={() => setTheme(profile.theme === 'dark' ? 'light' : 'dark')}
              >
                <NuqtaIcon name={profile.theme === 'dark' ? 'moon' : 'sun'} className="w-3.5 h-3.5" />
                <span>{profile.theme === 'dark' ? (isAr ? 'داكن' : 'Dark') : (isAr ? 'فاتح' : 'Light')}</span>
              </button>
            </div>

            <div className="toggle-row">
              <div className="toggle-copy">
                <strong>{isAr ? 'شريط التنقل العائم' : 'Navigation Dock'}</strong>
                <small>
                  {isAr
                    ? 'إظهار أو إخفاء شريط التنقل العائم أسفل الشاشة. يختفي في شاشة التركيز.'
                    : 'Show or hide the floating navigation dock. It steps aside on Focus.'}
                </small>
              </div>
              <input
                type="checkbox"
                className="toggle"
                checked={dockPrefs.visible}
                onChange={(event) => updateDockPrefs({ visible: event.target.checked })}
                aria-label={isAr ? 'إظهار شريط التنقل العائم' : 'Show navigation dock'}
              />
            </div>

            <div className="field theme-accent-field">
              <label>{isAr ? 'لون التطبيق' : 'App accent color'}</label>
              <small className="block text-[var(--fs-micro)] text-[var(--text-tertiary)]">
                {isAr
                  ? 'اختر اللون الذي يظهر في أزرار التطبيق وروابطه ومؤشراته، في المظهرين الفاتح والداكن.'
                  : 'Choose the color used for app buttons, links, and highlights in both themes.'}
              </small>
              <div className="theme-accent-options" role="group" aria-label={isAr ? 'ألوان التطبيق' : 'App colors'}>
                {ACCENT_PRESETS.map(({ name, color }) => (
                  <button
                    key={color}
                    type="button"
                    className="theme-accent-swatch"
                    style={{ '--swatch-color': color } as React.CSSProperties}
                    aria-label={isAr ? name.ar : name.en}
                    aria-pressed={profile.accentColor?.toLowerCase() === color}
                    title={isAr ? name.ar : name.en}
                    onClick={() => updateProfileAccentColor(color)}
                  />
                ))}
                <label className="theme-accent-picker">
                  <span>{isAr ? 'لون مخصص' : 'Custom color'}</span>
                  <input
                    type="color"
                    aria-label={isAr ? 'اختر لوناً مخصصاً' : 'Choose a custom color'}
                    value={profile.accentColor ?? '#269f70'}
                    onChange={(event) => updateProfileAccentColor(event.target.value)}
                  />
                </label>
                {profile.accentColor && (
                  <button type="button" className="btn small subtle" onClick={() => updateProfileAccentColor(undefined)}>
                    {isAr ? 'استعادة الأخضر الافتراضي' : 'Restore default green'}
                  </button>
                )}
              </div>
            </div>
          </div>

          <CompanionSettings isAr={isAr} />

          {/* Notifications & Audio System */}
          <div className="panel settings-section">
            <h2>{isAr ? 'الإشعارات والتنبيهات الصوتية' : 'Notifications & Audio Alerts'}</h2>
            <p>
              {isAr
                ? 'الإشعارات تظهر داخل نقطة دائماً. يمكنك اختيار ما يصلك، وتفعيل تنبيهات الجهاز عند إغلاق التطبيق.'
                : 'Notifications always appear inside NUQTA. Choose what reaches you, and optionally mirror them to the device.'}
            </p>

            <div className="space-y-3 pt-2">
              <div className="toggle-row">
                <div className="toggle-copy">
                  <strong>{isAr ? 'تنبيهات الجهاز' : 'Device alerts'}</strong>
                  <small>
                    {!notifSupported
                      ? isAr
                        ? 'هذا المتصفح لا يدعم تنبيهات الجهاز.'
                        : 'This browser does not support device alerts.'
                      : notifPermission === 'granted'
                      ? isAr
                        ? 'مسموح. تُعرض التنبيهات أيضاً خارج التطبيق.'
                        : 'Allowed. Alerts also appear outside the app.'
                      : notifPermission === 'denied'
                      ? isAr
                        ? 'محظور من إعدادات المتصفح. الإشعارات داخل التطبيق تعمل كالمعتاد.'
                        : 'Blocked in browser settings. In-app notifications still work.'
                      : isAr
                        ? 'يتطلب إذن المتصفح. الإشعارات داخل التطبيق تعمل بالفعل.'
                        : 'Needs browser permission. In-app notifications already work.'}
                  </small>
                </div>
                {notifPermission === 'granted' ? (
                  <input
                    type="checkbox"
                    className="toggle"
                    checked={notificationPreferences.browser}
                    onChange={(e) =>
                      setNotificationPreferences({ ...notificationPreferences, browser: e.target.checked })
                    }
                    aria-label={isAr ? 'تنبيهات الجهاز' : 'Device alerts'}
                  />
                ) : (
                  <button
                    type="button"
                    className="btn small primary"
                    disabled={!notifSupported || notifPermission === 'denied'}
                    onClick={handleRequestPermission}
                  >
                    {isAr ? 'تفعيل' : 'Enable'}
                  </button>
                )}
              </div>

              <div className="pt-1">
                <strong className="text-[var(--fs-xs)] text-[var(--text-primary)]">
                  {isAr ? 'أنواع الإشعارات' : 'What you get notified about'}
                </strong>
                <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {NOTIFICATION_CATEGORIES.map((category) => (
                    <label
                      key={category}
                      className="flex items-center justify-between gap-3 rounded-[var(--r-sm)] border border-[var(--border-subtle)] px-2.5 py-2"
                    >
                      <span className="text-[var(--fs-xs)] text-[var(--text-secondary)]">
                        {CATEGORY_LABEL[category][isAr ? 'ar' : 'en']}
                      </span>
                      <input
                        type="checkbox"
                        className="toggle"
                        checked={isCategoryEnabled(notificationPreferences, category)}
                        onChange={(e) =>
                          setNotificationPreferences({
                            ...notificationPreferences,
                            categories: {
                              ...notificationPreferences.categories,
                              [category]: e.target.checked
                            }
                          })
                        }
                        aria-label={CATEGORY_LABEL[category][isAr ? 'ar' : 'en']}
                      />
                    </label>
                  ))}
                </div>
              </div>

              <div className="toggle-row">
                <div className="toggle-copy">
                  <strong>{isAr ? 'ساعات الهدوء' : 'Quiet hours'}</strong>
                  <small>
                    {isAr
                      ? 'لا تُرسل تنبيهات الجهاز خلال هذه الفترة، لكن الإشعارات تبقى محفوظة في مركز الإشعارات.'
                      : 'Device alerts are not sent during this window. Notifications are still saved in the Notification Center.'}
                  </small>
                </div>
                <input
                  type="checkbox"
                  className="toggle"
                  checked={notificationPreferences.quietHours?.enabled === true}
                  onChange={(e) =>
                    setNotificationPreferences({
                      ...notificationPreferences,
                      quietHours: {
                        enabled: e.target.checked,
                        start: notificationPreferences.quietHours?.start ?? '22:00',
                        end: notificationPreferences.quietHours?.end ?? '07:00'
                      }
                    })
                  }
                  aria-label={isAr ? 'ساعات الهدوء' : 'Quiet hours'}
                />
              </div>

              {notificationPreferences.quietHours?.enabled && (
                <div className="flex flex-wrap items-center gap-2">
                  <NuqtaTimePicker
                    value={notificationPreferences.quietHours.start}
                    onChange={(e) =>
                      setNotificationPreferences({
                        ...notificationPreferences,
                        quietHours: { ...notificationPreferences.quietHours!, start: e.target.value }
                      })
                    }
                    isAr={isAr}
                    ariaLabel={isAr ? 'بداية ساعات الهدوء' : 'Quiet hours start'}
                    minuteStep={30}
                  />
                  <span className="text-[var(--fs-xs)] text-[var(--text-tertiary)]">
                    {isAr ? 'إلى' : 'to'}
                  </span>
                  <NuqtaTimePicker
                    value={notificationPreferences.quietHours.end}
                    onChange={(e) =>
                      setNotificationPreferences({
                        ...notificationPreferences,
                        quietHours: { ...notificationPreferences.quietHours!, end: e.target.value }
                      })
                    }
                    isAr={isAr}
                    ariaLabel={isAr ? 'نهاية ساعات الهدوء' : 'Quiet hours end'}
                    minuteStep={30}
                  />
                </div>
              )}

              <div className="pt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    const text = renderNotificationText('system.test', {}, { title: '' }, isAr);
                    notify({
                      category: 'system',
                      priority: 'normal',
                      title: text.title,
                      body: text.body,
                      route: { nav: 'profile' },
                      dedupeKey: `system:test:${crypto.randomUUID().slice(0, 8)}`,
                      messageId: 'system.test'
                    });
                  }}
                >
                  <NuqtaIcon name="bell" className="w-3.5 h-3.5 text-accent" />
                  <span>{isAr ? 'إشعار تجريبي' : 'Send a test notification'}</span>
                </button>

                <button
                  type="button"
                  className="btn subtle"
                  onClick={() => {
                    nuqtaAudio.play('task-reminder');
                  }}
                >
                  <NuqtaIcon name="timer" className="w-3.5 h-3.5" />
                  <span>{isAr ? 'نغمة المهمة' : 'Task tone'}</span>
                </button>

                <button
                  type="button"
                  className="btn subtle"
                  onClick={() => {
                    nuqtaAudio.play('habit-cue');
                  }}
                >
                  <NuqtaIcon name="repeat" className="w-3.5 h-3.5" />
                  <span>{isAr ? 'نغمة العادة' : 'Habit tone'}</span>
                </button>
              </div>

              <p className="text-[var(--fs-micro)] leading-[var(--lh-snug)] text-[var(--text-tertiary)]">
                {isAr
                  ? 'تُحفظ الإشعارات على هذا الجهاز فقط ولا تُزامن، لأن حالة القراءة تخصك أنت على هذا الجهاز.'
                  : 'Notifications are stored on this device only and are not synced, because read state is yours on this device.'}
              </p>
            </div>
          </div>

          {/* Data Portability Tools */}
          <div className="panel settings-section">
            <h2>{isAr ? 'أدوات ونقل البيانات (Data Portability)' : 'Data Portability & Backups'}</h2>
            <p>{isAr ? 'بياناتك ملكك بالكامل. يمكنك أخذ نسخة احتياطية أو استعادتها في أي وقت.' : 'No lock-in. Keep a local backup or restore anytime.'}</p>

            <div className="settings-actions">
              <button className="btn" onClick={handleExportJSON}>
                <NuqtaIcon name="arrow" className="w-3.5 h-3.5" />
                <span>{isAr ? 'تصدير نسخة احتياطية كاملة (JSON)' : 'Export Full Backup (JSON)'}</span>
              </button>

              <button className="btn" onClick={handleExportCSV}>
                <NuqtaIcon name="arrow" className="w-3.5 h-3.5" />
                <span>{isAr ? 'تصدير جدول المهام (CSV)' : 'Export Tasks (CSV)'}</span>
              </button>

              <label className="btn cursor-pointer justify-start">
                <NuqtaIcon name="plus" className="w-3.5 h-3.5" />
                <span>{isAr ? 'استيراد نسخة سابقة (JSON)' : 'Import Backup (JSON)'}</span>
                <input type="file" accept=".json" onChange={handleImportFile} className="hidden" />
              </label>

              <button className="btn" onClick={() => window.print()}>
                <NuqtaIcon name="book-open" className="w-3.5 h-3.5" />
                <span>{isAr ? 'طباعة / حفظ كـ PDF' : 'Print / Save as PDF'}</span>
              </button>
            </div>

            {importStatus && (
              <p className="text-xs text-accent font-mono text-center pt-3">{importStatus}</p>
            )}

            {NuqtaStorageEngine.isDemo() && (
              <p className="small-muted text-center pt-3">
                {isAr ? 'تعرض الآن بيانات تجريبية. امسح البيانات للبدء من الصفر.' : 'You are viewing sample data. Wipe to start fresh.'}
              </p>
            )}
            {NuqtaStorageEngine.isEmpty() && (
              <button className="btn w-full justify-center mt-3" onClick={handleLoadSample}>
                <span>{isAr ? 'تحميل بيانات تجريبية (اختياري)' : 'Load sample data (optional)'}</span>
              </button>
            )}

            <div className="subtle-line"></div>

            <div className="data-actions">
              <button onClick={handleClearThisDevice} className="btn danger w-full justify-center">
                <NuqtaIcon name="trash" className="w-3.5 h-3.5" />
                <span>{isAr ? 'امسح بيانات هذا الجهاز' : 'Clear data on this device'}</span>
              </button>
              <p className="small-muted">
                {isAr
                  ? 'يحذف من هذا المتصفح فقط ويوقف المزامنة هنا. الأجهزة الأخرى تحتفظ ببياناتها.'
                  : 'Removes data from this browser only and stops syncing here. Other devices keep their data.'}
              </p>

              {isSyncEnabled() && (
                <>
                  <div className="subtle-line"></div>
                  <button
                    onClick={handleDeleteEverywhere}
                    className="btn danger w-full justify-center"
                  >
                    <NuqtaIcon name="trash" className="w-3.5 h-3.5" />
                    <span>{isAr ? 'احذف البيانات من كل الأجهزة' : 'Delete data on every device'}</span>
                  </button>
                  <p className="small-muted">
                    {isAr
                      ? 'يحذف من هذا الجهاز ومن كل جهاز متزامن، ويمنع عودة البيانات من أي جهاز كان غير متصل. لا يمكن التراجع.'
                      : 'Deletes here and on every synced device, and stops an offline device from bringing it back. Cannot be undone.'}
                  </p>
                </>
              )}
            </div>
          </div>
        </section>

        {/* Right Column: Privacy Constitution */}
        <aside>
          <div className="panel settings-section">
            <div className="privacy-note">
              <span className="privacy-icon">
                <NuqtaIcon name="lock" className="w-5 h-5 text-accent" />
              </span>
              <div>
                <strong>{isAr ? 'دستور الخصوصية المطلقة' : 'Absolute Privacy by Design'}</strong>
                <p>
                  {isAr
                    ? 'صممت "نقطة" بمبدأ محلي-أولاً (Local-First). كل مهمة، عادة، فكرة، وتدوينة تُحفظ في قاعدة بيانات متصفحك مباشرة دون وسيط أو تتبع.'
                    : 'Nuqta runs entirely local-first. Your tasks, habits, reflections, and numbers never leave this machine.'}
                </p>
              </div>
            </div>

            <div className="space-y-2 mt-4 text-[11px] font-mono text-muted">
              <div className="flex items-center gap-2">
                <NuqtaIcon name="check" className="w-3.5 h-3.5 text-accent" />
                <span>{isAr ? 'تخزين خاص على جهازك فقط' : 'Private on-device storage'}</span>
              </div>
              <div className="flex items-center gap-2">
                <NuqtaIcon name="check" className="w-3.5 h-3.5 text-accent" />
                <span>{isAr ? 'بدون خوادم سحابية إلزامية' : 'Zero Cloud Surveillance'}</span>
              </div>
              <div className="flex items-center gap-2">
                <NuqtaIcon name="check" className="w-3.5 h-3.5 text-accent" />
                <span>{isAr ? 'تصدير حر بصيغة قياسية مفتوحة' : 'Open JSON / CSV Portability'}</span>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
