import { Menu } from "@/validations/menu-validation";
import { FormState } from "./general";

export type OrderFormState = {
  status?: string;
  errors?: {
    customer_name?: string[];
    table_id?: string[];
    status?: string[];
    _form?: string[];
  };
};

/**
 * State khusus generatePayment: setiap cabang balikan wajib membawa `data`,
 * sehingga pemanggil (summary.tsx) tidak perlu cek `data` undefined.
 */
export type GeneratePaymentState = FormState & {
  data: {
    payment_token: string;
    payment_order_id?: string;
    is_reused?: boolean;
  };
};

/**
 * State khusus reset data demo: pada cabang sukses, `data.deleted` berisi
 * jumlah order demo yang benar-benar terhapus (dari RPC).
 */
export type ResetDemoState = FormState & {
  data?: {
    deleted: number;
  };
};

export type Cart = {
  menu_id: string;
  quantity: number;
  nominal: number;
  notes: string;
  menu: Menu;
  order_id?: string;
};
