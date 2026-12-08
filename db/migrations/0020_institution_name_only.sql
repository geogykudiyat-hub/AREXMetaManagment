-- An institution is just its name (8 Dec 2026): phone, e-mail, address and GST number belong to each center. The GST
-- number moves to the center (optional, as before); the institution's other contact fields are removed. Existing GST
-- numbers are copied to every center of their institution first, so none is lost.
alter table org.centers add column if not exists gst_no text not null default '';--> statement-breakpoint
update org.centers c set gst_no = i.gst_no from org.institutions i where i.id = c.institution_id and i.gst_no <> '' and c.gst_no = '';--> statement-breakpoint
alter table org.institutions drop column if exists short_name;--> statement-breakpoint
alter table org.institutions drop column if exists phone;--> statement-breakpoint
alter table org.institutions drop column if exists email;--> statement-breakpoint
alter table org.institutions drop column if exists address;--> statement-breakpoint
alter table org.institutions drop column if exists gst_no;
