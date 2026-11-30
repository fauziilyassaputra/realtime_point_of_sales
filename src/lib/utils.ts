import { clsx, type ClassValue } from "clsx";
import { ChangeEvent } from "react";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function getImageData(event: ChangeEvent<HTMLInputElement>) {
  const file = event.target.files![0];
  const displayUrl = URL.createObjectURL(file);
  return { file, displayUrl };
}

export function convertIDR(number: number) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    minimumFractionDigits: 0,
  }).format(number);
}

// locale & timezone dikunci agar hasil render server dan client selalu sama
// (mencegah hydration mismatch pada tanggal)
const DATE_LOCALE = "id-ID";
const DATE_TIME_ZONE = "Asia/Jakarta";

function toValidDate(date?: Date | string | number | null) {
  if (date === null || date === undefined || date === "") return null;
  const parsed = new Date(date);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function formatDate(date?: Date | string | number | null) {
  const parsed = toValidDate(date);
  if (!parsed) return "-";

  return new Intl.DateTimeFormat(DATE_LOCALE, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: DATE_TIME_ZONE,
  }).format(parsed);
}

export function formatDateTime(date?: Date | string | number | null) {
  const parsed = toValidDate(date);
  if (!parsed) return "-";

  return new Intl.DateTimeFormat(DATE_LOCALE, {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: DATE_TIME_ZONE,
  }).format(parsed);
}
