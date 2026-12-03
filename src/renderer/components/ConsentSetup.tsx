// KVKK açık rızası olmayan hesap (Google/Apple ile açılan ya da rıza öncesi kayıt): devam etmeden önce rıza istenir.
// Kayıt formunda kutu işaretlenip Google/Apple'a gidildiyse rıza yeniden sorulmadan kaydedilir.
import { useEffect, useRef, useState } from 'react';
import { Check, LogOut } from 'lucide-react';
import { authErrorMessage, PRIVACY_URL, takePendingConsent, useAuth } from '../lib/auth';

export default function ConsentSetup({ onReady, onSignOut }: { onReady: () => Promise<void>; onSignOut: () => void }) {
  const { giveConsent } = useAuth();
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const auto = useRef(false);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await giveConsent();
      await onReady();
    } catch (e) {
      setError(authErrorMessage(e));
      setBusy(false);
    }
  };

  useEffect(() => {
    if (auto.current) return;
    auto.current = true;
    if (takePendingConsent()) void save();
  }, []);

  return (
    <div className="w-full max-w-sm text-left" data-testid="consent-setup">
      {error && <p className="mb-3 rounded border border-red-500/60 bg-red-900/30 px-3 py-2 text-sm" role="alert">{error}</p>}
      <h2 className="mb-1 text-center text-lg font-semibold">Son bir adım</h2>
      <p className="mb-4 text-center text-sm text-white/65">
        Kişisel verilerinin nasıl işlendiğini{' '}
        <a href={PRIVACY_URL} target="_blank" rel="noopener noreferrer" className="font-medium text-red-400 underline">KVKK Aydınlatma Metni</a>'nde okuyabilirsin.
      </p>
      <label className="flex items-start gap-2 rounded-lg border border-white/20 bg-white/5 px-3 py-3 text-sm">
        <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={checked} onChange={(e) => setChecked(e.target.checked)} data-testid="consent-check" />
        <span>Aydınlatma metninde belirtilen kişisel verilerimin, belirtilen amaçlarla işlenmesine ve yurt dışındaki sunucularda saklanmasına <b>açık rıza veriyorum</b>.</span>
      </label>
      <button className="btn-primary mt-3 w-full justify-center !py-2.5" disabled={!checked || busy} onClick={() => void save()} data-testid="consent-save">
        <Check size={17} /> {busy ? 'Kaydediliyor…' : 'Devam et'}
      </button>
      <div className="mt-6 flex justify-center">
        <button className="btn border-white/30 text-white hover:bg-white/10" onClick={onSignOut}><LogOut size={15} /> Çıkış yap</button>
      </div>
    </div>
  );
}
