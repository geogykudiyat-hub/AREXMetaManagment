import { MessageCircle, Phone } from "lucide-react";
import { cn } from "@/lib/utils";
import { telLink, whatsAppLink } from "@/components/enquiries/shared";

/** Call and WhatsApp, each at least 44 px tall so they're easy to hit on a phone. */
export function ContactButtons({ phone, size = "md", className }: { phone: string; size?: "sm" | "md"; className?: string }) {
  if (phone.startsWith("removed:")) return null;
  const base = cn("inline-flex items-center justify-center gap-1.5 rounded-xl font-semibold transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand/40", size === "sm" ? "h-11 px-3.5 text-sm" : "h-11 px-5 text-[15px]");
  const stop = (event: React.MouseEvent) => event.stopPropagation();
  return <div className={cn("flex gap-2", className)}>
    <a href={telLink(phone)} onClick={stop} className={cn(base, "bg-brand text-white hover:bg-brand-strong")}><Phone className="size-4" aria-hidden /> Call</a>
    <a href={whatsAppLink(phone)} onClick={stop} target="_blank" rel="noopener noreferrer" className={cn(base, "bg-[#15803d] text-white hover:bg-[#166534]")}><MessageCircle className="size-4" aria-hidden /> WhatsApp</a>
  </div>;
}
