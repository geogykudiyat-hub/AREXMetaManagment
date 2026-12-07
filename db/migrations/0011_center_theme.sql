-- Each center's colour theme, chosen by its manager (lib/themes.ts). Navy is the AREX look.
alter table org.centers add column if not exists theme text not null default 'navy';--> statement-breakpoint
alter table org.centers drop constraint if exists centers_theme_check;--> statement-breakpoint
alter table org.centers add constraint centers_theme_check check (theme in ('navy', 'teal', 'emerald', 'plum', 'maroon', 'saffron', 'graphite', 'sky'));
