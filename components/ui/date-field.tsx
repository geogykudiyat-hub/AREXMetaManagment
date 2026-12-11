import * as React from "react";
import { cn } from "@/lib/utils";

/*
  The one date (or time) box every screen uses, so they all match the rounded white fields and dropdowns around them.
  The iPhone shows nothing in an empty date box, so an empty one shows a faint hint ("Pick a date", "Any") instead,
  hidden while the box has focus so it never sits on top of what the person is typing on a laptop.
  The look of the control itself (date on the left, calendar icon on the right) lives in globals.css.
*/
const dateField = "h-11 w-full rounded-xl border border-input bg-surface px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive sm:text-sm";

function DateField({ hint, className, value, type = "date", ...props }: Omit<React.ComponentProps<"input">, "value"> & { value: string; hint?: string; type?: "date" | "time" }) {
  const empty = !value;
  return <span className="relative block min-w-0">
    <input type={type} value={value} className={cn("peer", dateField, empty && hint && "text-transparent focus:text-foreground", className)} {...props} />
    {empty && hint && <span aria-hidden className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-base font-normal text-slate-400 peer-focus:hidden sm:text-sm">{hint}</span>}
  </span>;
}

export { DateField };
