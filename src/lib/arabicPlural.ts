/**
 * Pure Arabic grammatical pluralization helpers (singular / dual / 3-10 plural / 11+ accusative singular).
 * Prevents awkward strings like "3 مريض" or "2 مراجع".
 */

export function formatPatientsAr(n: number): string {
  const count = Math.max(0, Math.floor(n));
  if (count === 0) return "0 مرضى";
  if (count === 1) return "مريض واحد";
  if (count === 2) return "مريضان";
  if (count >= 3 && count <= 10) return `${count} مرضى`;
  return `${count} مريضاً`;
}

export function formatVisitorsAr(n: number): string {
  const count = Math.max(0, Math.floor(n));
  if (count === 0) return "0 مراجعين";
  if (count === 1) return "مراجع واحد";
  if (count === 2) return "مراجعان";
  if (count >= 3 && count <= 10) return `${count} مراجعين`;
  return `${count} مراجعاً`;
}

export function formatReviewersOrVisitorsAr(n: number): string {
  return formatVisitorsAr(n);
}

export function formatStudentsAr(n: number): string {
  const count = Math.max(0, Math.floor(n));
  if (count === 0) return "0 طلبة";
  if (count === 1) return "طالب واحد";
  if (count === 2) return "طالبان";
  if (count >= 3 && count <= 10) return `${count} طلبة`;
  return `${count} طالباً`;
}

export function formatChairsAr(n: number): string {
  const count = Math.max(0, Math.floor(n));
  if (count === 0) return "0 كراسٍ";
  if (count === 1) return "كرسي واحد";
  if (count === 2) return "كرسيان";
  if (count >= 3 && count <= 10) return `${count} كراسٍ`;
  return `${count} كرسياً`;
}

export function formatSessionsAr(n: number): string {
  const count = Math.max(0, Math.floor(n));
  if (count === 0) return "0 جلسات";
  if (count === 1) return "جلسة واحدة";
  if (count === 2) return "جلستان";
  if (count >= 3 && count <= 10) return `${count} جلسات أسبوعية`;
  return `${count} جلسة أسبوعية`;
}

export function formatAppointmentsAr(n: number): string {
  const count = Math.max(0, Math.floor(n));
  if (count === 0) return "0 مواعيد";
  if (count === 1) return "موعد واحد";
  if (count === 2) return "موعدان";
  if (count >= 3 && count <= 10) return `${count} مواعيد`;
  return `${count} موعداً`;
}
