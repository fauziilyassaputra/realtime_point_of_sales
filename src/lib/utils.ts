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

// ReactFlow tidak dapat merender node yang tidak memiliki koordinat numerik,
// sedangkan kolom position_x/position_y pada tabel bersifat nullable
// (lihat migration 006). Nilai NULL/NaN dikembalikan ke grid berdasarkan
// urutan tabel supaya node tetap muncul dan tidak menumpuk di satu titik.
export function resolveTablePosition(
  position_x: number | null | undefined,
  position_y: number | null | undefined,
  index: number,
) {
  return {
    x: Number.isFinite(position_x) ? (position_x as number) : (index % 4) * 320,
    y: Number.isFinite(position_y)
      ? (position_y as number)
      : Math.floor(index / 4) * 200,
  };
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

// PostgREST membalas error ini bila function (RPC) belum dikenal cache schema —
// biasanya karena migration belum dijalankan, atau cache belum di-reload.
// Bentuk pesannya: "Could not find the function public.reset_demo_orders
// without parameters in the schema cache". Pesan asli sengaja tidak
// ditampilkan ke pengguna karena membingungkan.
export function isMissingRpcError(error: { message?: string } | null): boolean {
  const message = error?.message?.toLowerCase() ?? "";
  return (
    message.includes("schema cache") && message.includes("could not find the")
  );
}
