-- Each center's country (11 Dec 2026): every phone box at the center starts on its dialling code, and staff can pick
-- another for one number. Two-letter ISO code; existing centers are in India.
alter table org.centers add column if not exists country text not null default 'IN';--> statement-breakpoint
alter table org.centers drop constraint if exists centers_country_check;--> statement-breakpoint
alter table org.centers add constraint centers_country_check check (country ~ '^[A-Z]{2}$');
