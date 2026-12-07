"use client";
import { useParams } from "next/navigation";
import { CenterScreen } from "@/components/org/center-screen";

/** One center's value tiers and staff (administrators and that center's managers; the server checks too). */
export default function CenterPage() {
  const { id } = useParams<{ id: string }>();
  return <CenterScreen key={id} id={id} />;
}
