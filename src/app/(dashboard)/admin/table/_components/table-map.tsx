"use client";

import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@/components/ui/hover-card";
import { createClient } from "@/lib/supabase/client";
import { cn, resolveTablePosition } from "@/lib/utils";
import { TableMapType } from "@/validations/table-validation";
import { ReactFlow, Background, Node, NodeChangeset } from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";

type TableNodeType = Node<{
  id: string;
  label: string;
  capacity: number;
  status: string;
}>;

export function TableNode({
  data,
}: {
  data: {
    id: string;
    label: string;
    capacity: number;
    status: string;
  };
}) {
  const [openCreateOrder, setOpenCreateOrder] = useState(false);

  return (
    <HoverCard>
      <HoverCardTrigger>
        <div
          className={cn(
            "bg-muted rounded-lg flex items-center justify-center outline-2 outline-offset-4 outline-dashed",
            {
              "w-20 h-20": data.capacity === 2,
              "w-32 h-20": data.capacity === 4,
              "w-38 h-20": data.capacity === 6,
              "w-48 h-20": data.capacity === 8,
              "w-64 h-20": data.capacity === 10,
            },
            {
              "outline-amber-600": data.status === "reserved",
              "outline-green-600": data.status === "available",
              "outline-blue-600": data.status === "unavailable",
            }
          )}
        >
          {data.label}
        </div>
      </HoverCardTrigger>
      <HoverCardContent className="mt-2">
        <div className="flex flex-col gap-2">
          <h4 className="text-sm font-semibold">Table {data.label} </h4>
          <p className="text-xs text-muted-foreground">
            Capacity: {data.capacity}
          </p>
          <p className="text-xs text-muted-foreground">Status: {data.status}</p>
        </div>
      </HoverCardContent>
    </HoverCard>
  );
}

export default function TableMap({ tables }: { tables: TableMapType[] }) {
  const nodeTypes = {
    tableNode: TableNode,
  };

  const initialNodes = useMemo<TableNodeType[]>(() => {
    return tables.map((table, index) => ({
      id: table.id,
      position: resolveTablePosition(
        table.position_x,
        table.position_y,
        index,
      ),
      data: {
        id: table.id,
        label: table.name,
        capacity: table.capacity,
        status: table.status,
      },
      type: "tableNode",
    }));
  }, [tables]);

  const [nodes, setNodes] = useState<TableNodeType[]>(initialNodes);
  const supabase = createClient();

  const onNodesChange = useCallback(
    async (changes: NodeChangeset<TableNodeType>) => {
      setNodes((nodesSnapShot) => changes.applyTo(nodesSnapShot));

      const [positionChange] = changes.getByType("position");
      if (positionChange?.dragging === false) {
        const x = positionChange.position?.x;
        const y = positionChange.position?.y;

        // jangan menulis undefined ke kolom posisi: nilai yang tidak valid
        // akan tersimpan sebagai NULL dan node tidak dapat dirender lagi
        // (lihat migration 006 & 008).
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;

        const { status } = await supabase
          .from("tables")
          .update({
            position_x: x,
            position_y: y,
          })
          .eq("id", positionChange.id);

        if (status === 204) {
          toast.success("Table position updated");
        }
      }
    },
    []
  );

  return (
    <div className="w-full h-[80vh] rounded-lg">
      {tables.length > 0 && (
        <ReactFlow
          proOptions={{ hideAttribution: true }}
          nodes={nodes}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
        >
          <Background />
        </ReactFlow>
      )}
    </div>
  );
}
