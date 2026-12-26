import type { MoneyPaise } from '../types/common';

const inrFormatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatINR(paise: MoneyPaise): string {
  const rupees = paise / 100;
  const sign = rupees < 0 ? '-' : '';
  return `${sign}₹${inrFormatter.format(Math.abs(rupees))}`;
}

export function rupeesToPaise(rupees: number): MoneyPaise {
  return Math.round(rupees * 100);
}

export function formatISTDateTime(iso: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date) + ' IST';
}

export const formatDateTimeIST = formatISTDateTime;

export function formatISTDate(iso: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

const istDateIsoFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function todayIST(referenceDate: Date = new Date()): string {
  return istDateIsoFormatter.format(referenceDate);
}

export function toISTDateISO(input: Date | string): string {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return todayIST();
  return istDateIsoFormatter.format(date);
}

export function formatDateDMY(isoDate: string): string {
  if (!isoDate) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) return formatISTDate(isoDate);
  return `${match[3]}-${match[2]}-${match[1]}`;
}

export function formatTime12h(hhmm: string): string {
  if (!hhmm) return '—';
  const match = /^(\d{1,2}):(\d{2})/.exec(hhmm.trim());
  if (!match) return hhmm;
  const hour24 = Number(match[1]);
  const minute = match[2];
  if (!Number.isFinite(hour24) || hour24 < 0 || hour24 > 23) return hhmm;
  const period = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${String(hour12).padStart(2, '0')}:${minute} ${period}`;
}

export function toISTIso(isoDate: string, hhmm: string): string {
  const cleanDate = (isoDate || '').trim();
  const cleanTime = (hhmm || '00:00').trim().slice(0, 5);
  const parsed = new Date(`${cleanDate}T${cleanTime}:00+05:30`);
  if (Number.isNaN(parsed.getTime())) return nowISO();
  return parsed.toISOString();
}

export function nowISO(): string {
  return new Date().toISOString();
}

export function maskMobile(mobile: string): string {
  if (mobile.length < 6) return mobile;
  return `${mobile.slice(0, 2)}XXXX${mobile.slice(-4)}`;
}
