import { stageStep, stageSteps } from "@/components/enquiries/shared";
import { cn } from "@/lib/utils";

/** The five-step stage path. "bar" is the slim card version; "path" names every step, for the enquiry's own page. */
export function StageBar({ e, variant = "bar", className }: { e: { stage: number; status: string; label?: string | null }; variant?: "bar" | "path"; className?: string }) {
  const step = stageStep(e);
  const closedOther = e.status !== "OPEN" && e.status !== "WON";
  const fill = (i: number) => i < step ? (closedOther ? "bg-slate-400" : e.status === "WON" ? "bg-emerald-600" : "bg-brand") : "bg-slate-200";
  if (variant === "bar") return <div className={className}>
    <div className="flex gap-1" aria-hidden>{stageSteps.map((_, i) => <span key={i} className={cn("h-1.5 flex-1 rounded-full", fill(i))} />)}</div>
    <p className="mt-1 text-xs text-slate-500">Stage {step} of {stageSteps.length} · <span className="font-medium text-slate-700">{stageSteps[step - 1]}</span></p>
  </div>;
  // Narrow phones: one line naming where it stands; from 640 px every step is named under its part of the path.
  return <div className={className}>
    <ol aria-label={`Stage ${step} of ${stageSteps.length}: ${stageSteps[step - 1]}`} className="grid grid-cols-5 gap-1">
      {stageSteps.map((name, i) => <li key={name} aria-current={i === step - 1 ? "step" : undefined} className="min-w-0">
        <span className={cn("block h-1.5 rounded-full", fill(i))} />
        <span className={cn("mt-1.5 hidden text-xs leading-tight sm:block", i === step - 1 ? "font-semibold text-foreground" : "text-slate-500")}>{name}</span>
      </li>)}
    </ol>
    <p aria-hidden className="mt-1.5 text-xs text-slate-500 sm:hidden">Stage {step} of {stageSteps.length} · <span className="font-semibold text-foreground">{stageSteps[step - 1]}</span></p>
  </div>;
}
