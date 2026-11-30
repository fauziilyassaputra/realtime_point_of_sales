import Script from "next/script";
import DetailOrder from "./_components/detail-order";
import { environment } from "@/configs/environment";

export const metadata = {
  title: "WPU Cafe | Detail Order",
};

declare global {
  interface Window {
    snap: any;
  }
}

export default async function DetailOrderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const isMidtransConfigured = Boolean(
    environment.MIDTRANS_API_URL && environment.MIDTRANS_CLIENT_KEY
  );

  return (
    <div className="w-full">
      {isMidtransConfigured && (
        <Script
          src={`${environment.MIDTRANS_API_URL}/snap/snap.js`}
          data-client-key={environment.MIDTRANS_CLIENT_KEY}
          strategy="lazyOnload"
          unsafe-inline
        />
      )}
      <DetailOrder id={id} />
    </div>
  );
}
