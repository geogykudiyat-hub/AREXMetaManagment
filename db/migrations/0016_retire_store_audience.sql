-- The one customer audience per ad account (Set-up → Customer audience) is retired (8 Dec 2026): audiences are made on
-- Meta Ads → Audience, per center, with Meta's labels. Switched off here so the sender stops updating it; the list
-- already in Meta is left as it is.
update meta_ads.meta_ad_stores set audience_enabled = false where audience_enabled;
