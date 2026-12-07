import { pwaName } from "@/lib/site";

/**
 * The logo. Wherever dark mode is on, the light version of the same logo shows instead (rules in globals.css), except
 * inside .theme-light (the sign-in card), which always shows the normal one. The AREX. icon (blue on cream; white on blue in dark mode): public/brand/logo-icon*.png.
 */
export function BrandLogo({ size, alt = "", className = "" }: { size: number; alt?: string; className?: string }) {
  const style = { width: size, height: size };
  return <>
    <img src="/brand/logo-icon.png" alt={alt} width={size} height={size} style={style} className={`brand-logo-default shrink-0 ${className}`} />
    {/* Hidden unless dark mode is on; lazy, so light-mode screens never download it. */}
    <img src="/brand/logo-icon-dark.png" alt={alt} width={size} height={size} style={style} loading="lazy" className={`brand-logo-light shrink-0 ${className}`} />
  </>;
}

/**
 * Logo and name, shown once at the top of the workspace. `logo` is the person's center's own (uploaded in Setup). It
 * keeps its real shape (up to 3 times as wide as it is tall) and is never cropped.
 */
export function BrandMark({ size = 30, name, logo }: { size?: number; name: string; logo?: string }) {
  return <span className="flex min-w-0 items-center gap-2.5">
    {logo ? <img src={logo} alt="" height={size} style={{ height: size, width: "auto", maxWidth: size * 3 }} className="shrink-0 object-contain" /> : <BrandLogo size={size} />}
    {/* Long names wrap to a second line rather than being cut off. */}
    <span className="line-clamp-2 min-w-0 font-brand text-[19px] leading-tight font-bold tracking-tight break-words text-brand-text">{name}</span></span>;
}

/**
 * A center's logo on a white tile with room around it, never cropped (object-contain inside padding, no clipping).
 * Without a logo: the center's code, or the app's logo.
 */
export function LogoTile({ src, size = 44, label, className = "" }: { src?: string | null; size?: number; label?: string; className?: string }) {
  return <span style={{ height: size, minWidth: size, maxWidth: Math.round(size * 1.6) }}
    className={`flex shrink-0 items-center justify-center rounded-xl border bg-white p-1 text-xs font-bold text-brand-text ${className}`}>
    {src ? <img src={src} alt="" className="max-h-full max-w-full object-contain" /> : label ? <span className="px-1">{label}</span> : <BrandLogo size={size - 12} />}
  </span>;
}

/**
 * The top of the menu: the AREX icon × the center's logo, nothing else (design option C). The center's logo keeps its
 * real shape (up to 3 times as wide as tall) and is never cropped; on narrow phones it shrinks. No center logo: the AREX
 * icon and name.
 */
export function Lockup({ logo, name, size = 30 }: { logo?: string; name?: string; size?: number }) {
  return <span className="flex min-w-0 items-center gap-2">
    <BrandLogo size={size} alt={logo ? "AREX" : ""} />
    {logo ? <>
      <span className="shrink-0 text-sm font-semibold text-slate-400" aria-hidden>×</span>
      <img src={logo} alt={name ?? ""} height={size} style={{ height: size, maxWidth: size * 3 }} className="w-auto min-w-0 shrink object-contain" />
    </> : <span className="font-brand text-[19px] leading-tight font-bold tracking-tight text-brand-text">{pwaName}</span>}
  </span>;
}
