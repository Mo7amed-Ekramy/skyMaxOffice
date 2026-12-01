'use client';
import { useState } from 'react';
import { REVIEW_MODE } from '@/lib/client';

export default function ReviewBanner() {
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  if (!REVIEW_MODE) return null;
  const reset = async () => {
    const arabic = document.documentElement.dir === 'rtl';
    if (!window.confirm(arabic ? 'إعادة البيانات التجريبية الأصلية؟ سيتم حذف تغييرات التجربة في هذا المتصفح.' : 'Restore the sample data? This clears demo changes in this browser.')) return;
    setBusy(true); setError('');
    try { await (await import('@/lib/review-store')).resetReview(); }
    catch { setError(arabic ? 'تعذرت إعادة التجربة. تحقق من السماح بتخزين البيانات في المتصفح.' : 'Could not reset the demo. Check that browser storage is allowed.'); }
    finally { setBusy(false); }
  };
  return <div className="review-banner" role="region" aria-label="Manager review"><p><span className="review-en"><strong>Manager review</strong> · Sample data stays in this browser.</span><span className="review-ar" lang="ar"><strong>معاينة للمدير</strong> · البيانات التجريبية محفوظة في هذا المتصفح فقط.</span>{error && <span role="alert">{error}</span>}</p><button type="button" onClick={() => void reset()} disabled={busy}><span className="review-en">{busy ? 'Resetting…' : 'Reset demo'}</span><span className="review-ar" lang="ar">{busy ? 'جارٍ الإعادة…' : 'إعادة التجربة'}</span></button></div>;
}
