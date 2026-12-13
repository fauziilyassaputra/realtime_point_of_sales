"use client";

import LineCharts from "@/components/common/line-chart";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { createClient } from "@/lib/supabase/client";
import { convertIDR, formatDate } from "@/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { RotateCcw } from "lucide-react";
import Link from "next/link";
import path from "path";
import { useState } from "react";
import { resetAllDemoOrders } from "@/actions/demo-action";
import DialogResetDemo from "../../_components/dialog-reset-demo";

export default function Dashboard() {
  const supabase = createClient();
  const [isResetOpen, setIsResetOpen] = useState(false);

  const lastWeek = new Date();
  lastWeek.setDate(lastWeek.getDate() - 6);
  lastWeek.setHours(0, 0, 0, 0);

  const { data: orders } = useQuery({
    queryKey: ["orders-per-day"],
    queryFn: async () => {
      const { data } = await supabase
        .from("orders")
        .select("created_at")
        .eq("status", "settled")
        .eq("is_demo", false)
        .gte("created_at", lastWeek.toISOString())
        .order("created_at");
      const counts: Record<string, number> = {};

      (data ?? []).forEach((order) => {
        const date = new Date(order.created_at).toISOString().slice(0, 10);
        counts[date] = (counts[date] || 0) + 1;
      });
      return Object.entries(counts).map(([name, total]) => ({ name, total }));
    },
  });

  const thisMonth = new Date(
    new Date().getFullYear(),
    new Date().getMonth(),
    1
  ).toISOString();

  // const lastMonth = new Date(new Date().getFullYear(), 0, 1).toISOString();
  const lastMonth = new Date(
    new Date().getFullYear(),
    new Date().getMonth() - 1,
    1
  ).toISOString();

  const { data: revenue } = useQuery({
    queryKey: ["revenue"],
    queryFn: async () => {
      const { data: dataThisMonth } = await supabase
        .from("orders_menus")
        .select("nominal, created_at, orders!inner (is_demo)")
        .eq("orders.is_demo", false)
        .gte("created_at", thisMonth);
      const { data: dataLastMonth } = await supabase
        .from("orders_menus")
        .select("nominal, created_at, orders!inner (is_demo)")
        .eq("orders.is_demo", false)
        .gte("created_at", lastMonth)
        .lt("created_at", thisMonth);

      const totalRevenueThisMonth = (dataThisMonth ?? []).reduce(
        (sum, item) => {
          return sum + item.nominal;
        },
        0
      );
      const totalRevenueLastMonth = (dataLastMonth ?? []).reduce(
        (sum, item) => {
          return sum + item.nominal;
        },
        0
      );
      const growthRate =
        totalRevenueLastMonth === 0
          ? 0
          : (
              ((totalRevenueThisMonth - totalRevenueLastMonth) /
                totalRevenueLastMonth) *
              100
            ).toFixed(2);

      const daysInData = new Set(
        (dataThisMonth ?? []).map((item) =>
          new Date(item.created_at).toISOString().slice(0, 10)
        )
      ).size;

      const averageRevenueThisMonth =
        daysInData > 0 ? totalRevenueThisMonth / daysInData : 0;

      return {
        totalRevenueThisMonth,
        totalRevenueLastMonth,
        growthRate,
        averageRevenueThisMonth,
      };
    },
  });

  const { data: totalOrder } = useQuery({
    queryKey: ["total-order"],
    queryFn: async () => {
      const { count } = await supabase
        .from("orders")
        .select("id", { count: "exact" })
        .eq("status", "settled")
        .eq("is_demo", false)
        .gte("created_at", thisMonth);

      return count;
    },
  });
  const { data: lastOrders } = useQuery({
    queryKey: ["last-order"],
    queryFn: async () => {
      const { data } = await supabase
        .from("orders")
        .select("id, order_id, customer_name, status, tables (name, id)")
        .eq("status", "process")
        .eq("is_demo", false)
        .limit(5)
        .order("created_at", { ascending: false });
      return data;
    },
  });

  return (
    <div className="w-full">
      <div className="flex flex-col lg:flex-row mb-4 gap-2 justify-between w-full">
        <h1 className="text-2xl font-bold">Dashpoard</h1>
        <Button
          variant="outline"
          className="cursor-pointer self-start lg:self-auto"
          onClick={() => setIsResetOpen(true)}
        >
          <RotateCcw /> Reset data demo
        </Button>
      </div>
      <DialogResetDemo
        open={isResetOpen}
        onOpenChange={setIsResetOpen}
        action={resetAllDemoOrders}
        scope="admin"
      />
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
        <Card>
          <CardHeader>
            <CardDescription>Total Revenue</CardDescription>
            <CardTitle className="text-3xl font-bold">
              {convertIDR(revenue?.totalRevenueThisMonth ?? 0)}
            </CardTitle>
          </CardHeader>
          <CardFooter>
            <div className="text-muted-foreground text-sm">
              *Revenue this month
            </div>
          </CardFooter>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Average Revenue</CardDescription>
            <CardTitle className="text-3xl font-bold">
              {convertIDR(revenue?.averageRevenueThisMonth ?? 0)}
            </CardTitle>
          </CardHeader>
          <CardFooter>
            <div className="text-muted-foreground text-sm">
              *Average per day
            </div>
          </CardFooter>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Total Order</CardDescription>
            <CardTitle className="text-3xl font-bold">
              {totalOrder ?? 0}
            </CardTitle>
          </CardHeader>
          <CardFooter>
            <div className="text-muted-foreground text-sm">
              *Order settled this month
            </div>
          </CardFooter>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Growth Rate</CardDescription>
            <CardTitle className="text-3xl font-bold">
              {revenue?.growthRate ?? 0}%
            </CardTitle>
          </CardHeader>
          <CardFooter>
            <div className="text-muted-foreground text-sm">
              *Compare to last month
            </div>
          </CardFooter>
        </Card>
      </div>
      <div className="flex flex-col lg:flex-row gap-4">
        <Card className="w-full lg:w-2/3">
          <CardHeader>
            <CardTitle>Order Create Per Week</CardTitle>
            <CardDescription>
              Showing orders from {formatDate(lastWeek)} to {formatDate(new Date())}
            </CardDescription>
            <div className="w-full h-64 p-6">
              <LineCharts data={orders} />
            </div>
          </CardHeader>
        </Card>
        <Card className="w-full lg:w-1/3">
          <CardHeader>
            <CardTitle>Active Order</CardTitle>
            <CardDescription>Showing last 5 active orders</CardDescription>
          </CardHeader>
          <div className="px-6">
            {(lastOrders ?? []).length > 0 ? (
              (lastOrders ?? []).map((order) => (
                <div
                  className="flex items-center gap-4 justify-between mb-4 border-2 p-3 rounded-2xl"
                  key={order.id}
                >
                  <div className="">
                    <h3 className="font-semibold">{order?.customer_name}</h3>
                    <p className="text-sm text-muted-foreground">
                      Table:{" "}
                      {(order?.tables as unknown as { name: string })?.name}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      Order ID: {order?.id}
                    </p>
                  </div>
                  <Link href={`/order/${order?.order_id}`}>
                    <Button className="mt-2" size="sm">
                      Detail
                    </Button>
                  </Link>
                </div>
              ))
            ) : (
              <div className="flex items-center justify-center text-accent-foreground">
                <p>No active orders</p>
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
