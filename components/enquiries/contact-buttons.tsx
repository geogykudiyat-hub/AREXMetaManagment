import { MessageCircle, Phone } from "lucide-react";
import { cn } from "@/lib/utils";
import { telLink, whatsAppLink } from "@/components/enquiries/shared";
import { openOutcome } from "@/components/enquiries/pending-call";

/**
 * Call and WhatsApp, each at least 44 px tall so they're easy to hit on a phone. compact: WhatsApp as an icon only.
 * With an enquiry, a tap also opens Update call outcome (and remembers it, in case the phone reloads the app).
 */
export function ContactButtons({ phone, size = "md", compact, className, enquiry }: { phone: string; size?: "sm" | "md"; compact?: boolean; className?: string; enquiry?: { id: string; no: number } }) {
  if (phone.startsWith("removed:")) return null;
  const base = cn("inline-flex items-center justify-center gap-1.5 rounded-xl font-semibold transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand/40", size === "sm" ? "h-11 px-3.5 text-sm" : "h-11 px-5 text-[15px]");
  const tap = (channel: "call" | "whatsapp") => (event: React.MouseEvent) => {
    event.stopPropagation();
    if (enquiry) openOutcome({ id: enquiry.id, no: enquiry.no, channel }, true);
  };
  return <div className={cn("flex gap-2", className)}>
    <a href={telLink(phone)} onClick={tap("call")} className={cn(base, "bg-brand text-white hover:bg-brand-strong")}><Phone className="size-4" aria-hidden /> Call</a>
    <a href={whatsAppLink(phone)} onClick={tap("whatsapp")} target="_blank" rel="noopener noreferrer" aria-label={compact ? "WhatsApp" : undefined} className={cn(base, "bg-[#15803d] text-white hover:bg-[#166534]", compact && "w-11 px-0")}><MessageCircle className="size-4" aria-hidden />{!compact && " WhatsApp"}</a>
  </div>;
}
