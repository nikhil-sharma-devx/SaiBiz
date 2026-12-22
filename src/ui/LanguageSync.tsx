import { useEffect } from 'react';
import { useSession } from '@/state/session';
import { getOpsSettings } from '@/services/opsSettings';
import { parseLang, useLang } from '@/i18n';

/** Applies the saved language when the app opens and after a sync brings in a change. */
export function LanguageSync() {
  const env = useSession((s) => s.env);
  const version = useSession((s) => s.dataVersion);
  const setLang = useLang((s) => s.setLang);
  useEffect(() => {
    if (!env) { setLang('en'); return; }
    let alive = true;
    void getOpsSettings(env.db).then((o) => { if (alive) setLang(parseLang(o.language)); }).catch(() => undefined);
    return () => { alive = false; };
  }, [env, version, setLang]);
  return null;
}
