import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, ExternalLink, QrCode } from 'lucide-react';

const MERCHANT_VPA = 'twiggy.pay@okaxis';
const MERCHANT_NAME = 'Twiggy Foods';

export interface UpiQrCardProps {
  amount: number;
  note: string;
  payerUpiId?: string;
  compact?: boolean;
  onCopyNotify?: (message: string) => void;
}

export function buildUpiUri(amount: number, note: string): string {
  const safeAmount = Number.isFinite(amount) ? amount.toFixed(2) : '0.00';
  const params = new URLSearchParams({
    pa: MERCHANT_VPA,
    pn: MERCHANT_NAME,
    am: safeAmount,
    cu: 'INR',
    tn: note.slice(0, 60),
  });
  return `upi://pay?${params.toString()}`;
}

export function UpiQrCard({
  amount,
  note,
  payerUpiId,
  compact = false,
  onCopyNotify,
}: UpiQrCardProps) {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const upiUri = buildUpiUri(amount, note);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(upiUri, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: compact ? 180 : 220,
      color: {
        dark: '#141210',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [upiUri, compact]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(MERCHANT_VPA);
      setCopied(true);
      onCopyNotify?.(`Copied ${MERCHANT_VPA}`);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      onCopyNotify?.(`UPI ID: ${MERCHANT_VPA}`);
    }
  };

  return (
    <div className="rounded-lg border border-[#E7E3DC] bg-white p-3.5">
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#EFECE6]">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#141210]">
          <QrCode className="h-3.5 w-3.5 text-[#D9480F]" />
          <span>Scan & pay via UPI</span>
        </div>
        <span className="font-mono text-xs font-semibold tabular-nums text-[#141210]">
          ₹{amount}
        </span>
      </div>

      <div className={`flex flex-col items-center gap-2.5 ${compact ? 'pt-3' : 'pt-3.5'}`}>
        <div className="rounded-lg border border-[#E7E3DC] bg-white p-2 shadow-xs">
          {dataUrl ? (
            <img
              src={dataUrl}
              alt={`UPI QR code to pay ₹${amount} to ${MERCHANT_NAME}`}
              width={compact ? 148 : 176}
              height={compact ? 148 : 176}
              className="block rounded"
            />
          ) : (
            <div
              className={`flex items-center justify-center rounded bg-[#FAF9F7] text-[11px] text-[#736C64] ${
                compact ? 'h-[148px] w-[148px]' : 'h-[176px] w-[176px]'
              }`}
            >
              Generating QR...
            </div>
          )}
        </div>

        <div className="w-full space-y-1 text-center">
          <div className="text-[11px] font-medium text-[#5C564F]">
            GPay · PhonePe · Paytm · BHIM
          </div>
          {payerUpiId && (
            <div className="text-[11px] text-[#736C64] truncate">
              From <span className="font-mono text-[#3D3832]">{payerUpiId}</span>
            </div>
          )}
        </div>

        <div className="flex w-full items-center justify-between gap-2 rounded-md border border-[#EFECE6] bg-[#FAF9F7] px-2.5 py-1.5">
          <span className="truncate font-mono text-[11px] text-[#141210]">{MERCHANT_VPA}</span>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[#D9480F] hover:text-[#B83B0A]"
            aria-label="Copy merchant UPI ID"
          >
            {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>

        <a
          href={upiUri}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-[#E7E3DC] bg-[#FAF9F7] py-1.5 text-[11px] font-medium text-[#141210] transition-colors hover:bg-[#EFECE6]"
        >
          <ExternalLink className="h-3 w-3" />
          <span>Open UPI app</span>
        </a>

        <p className="text-center text-[10px] leading-snug text-[#736C64]">
          Demo checkout — scan to test in any UPI app or tap Confirm below once paid.
        </p>
      </div>
    </div>
  );
}
