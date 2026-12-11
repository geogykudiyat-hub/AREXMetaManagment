import { sql } from "drizzle-orm";
import { bigint, boolean, check, customType, date, foreignKey, index, integer, jsonb, pgSchema, primaryKey, serial, smallint, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

// Each part of the app has its own schema (folder) in Postgres; `public` stays empty. Add new modules the same way and
// list the schema in db/lock-data-api.sql and db/index.ts.
export const accountsSchema = pgSchema("accounts");
export const signInSchema = pgSchema("sign_in");
export const orgSchema = pgSchema("org");
export const salesSchema = pgSchema("sales");
export const audienceSchema = pgSchema("audience");

// Split tables (db/migrations/0019_split_by_center.sql): customers is kept as one table per institution; purchases,
// center customers, Meta list members and audience people as one table per institution holding one table per center.
// Postgres partitions do that; drizzle-kit can't describe them, so these tables change only through hand-written
// migrations, and their keys always include institution_id (and center_id).

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

/** The people who can sign in. There is no sign-up: the first administrator comes from scripts/create-admin.mjs. */
export const users = accountsSchema.table("users", {
  id: serial("id").primaryKey(),
  fullName: text("full_name").notNull(),
  email: text("email").notNull(),
  role: text("role").notNull().default("member"), // "admin" | "member"
  active: boolean("active").notNull().default(true),
  passwordHash: text("password_hash"),
  // Changing the password ends every session and every trusted browser of that person.
  passwordChangedAt: text("password_changed_at"),
  lastSignInAt: text("last_sign_in_at"),
  createdAt: text("created_at").notNull(),
  // The institution an administrator runs, and the one a manager or sales person works for (org.institutions).
  // Empty only for the very first administrator, until they fill in the institution's details.
  institutionId: text("institution_id"),
  phone: text("phone"),
  // Set when someone else chose the password (a new person, or a reset): they must choose their own before anything else.
  mustChangePassword: boolean("must_change_password").notNull().default(false),
  addedBy: integer("added_by"),
  // Set when an administrator or manager deactivates the person (active = false); cleared when they come back.
  deactivatedAt: text("deactivated_at"),
}, table => [
  uniqueIndex("uq_users_email").on(table.email),
  index("idx_users_institution").on(table.institutionId),
  foreignKey({ columns: [table.institutionId], foreignColumns: [institutions.id], name: "fk_users_institution" }),
]);

/** One row per signed-in browser. Only a hash of the cookie's token is kept. */
export const sessions = signInSchema.table("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  expiresAt: text("expires_at").notNull(),
  passwordChangedAt: text("password_changed_at"),
  // An administrator's choice, made after each sign-in (design option C): which institution, and optionally which one
  // of its centers, every screen shows. viewChosen false: not chosen yet, so the choose page opens. Chosen with no
  // institution: all institutions. Only administrators have one; it never widens what anyone may see.
  viewInstitutionId: text("view_institution_id"),
  viewCenterId: text("view_center_id"),
  viewChosen: boolean("view_chosen").notNull().default(false),
}, table => [index("idx_sessions_user").on(table.userId)]);

/** The code step, opened once the password is correct. Only a hash of the code is kept. */
export const loginChallenges = signInSchema.table("login_challenges", {
  id: text("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  codeHash: text("code_hash").notNull(),
  recipient: text("recipient").notNull(),
  attempts: integer("attempts").notNull().default(0),
  sends: integer("sends").notNull().default(1),
  lastSentAt: text("last_sent_at").notNull(),
  expiresAt: text("expires_at").notNull(),
  consumedAt: text("consumed_at"),
  createdAt: text("created_at").notNull(),
}, table => [index("idx_login_challenges_user").on(table.userId, table.createdAt)]);

/** Password attempts that have not (yet) succeeded, by hash of the e-mail and of the network address. */
export const signInAttempts = signInSchema.table("sign_in_attempts", {
  id: serial("id").primaryKey(),
  emailHash: text("email_hash").notNull(),
  addressHash: text("address_hash").notNull(),
  createdAt: text("created_at").notNull(),
}, table => [
  index("idx_sign_in_attempts_email").on(table.emailHash, table.createdAt),
  index("idx_sign_in_attempts_address").on(table.addressHash, table.createdAt),
]);

/** A browser that passed the code skips it for 30 days, while the password stays the same. */
export const trustedDevices = signInSchema.table("trusted_devices", {
  id: serial("id").primaryKey(),
  tokenHash: text("token_hash").notNull(),
  userId: integer("user_id").notNull().references(() => users.id),
  expiresAt: text("expires_at").notNull(),
  passwordChangedAt: text("password_changed_at"),
}, table => [uniqueIndex("uq_trusted_devices").on(table.tokenHash, table.userId)]);

/* ------------------------------------------------------------------ institutions, centers and staff (schema org) */

/** A business: just its name, and its centers. Contact details, GST number, logo and categories belong to each center. */
export const institutions = orgSchema.table("institutions", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  // Deleted: hidden everywhere, restorable for 30 days (its centers are deleted with it).
  deletedAt: text("deleted_at"),
});

/** What a center sells, picked when a sale is recorded there. Hidden, never deleted, once a sale uses it. */
export const categories = orgSchema.table("categories", {
  id: text("id").primaryKey(),
  centerId: text("center_id").notNull().references(() => centers.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  position: integer("position").notNull().default(0),
  active: boolean("active").notNull().default(true),
  createdAt: text("created_at").notNull(),
}, table => [uniqueIndex("uq_categories_name").on(table.centerId, sql`lower(${table.name})`)]);

/** A shop or branch of an institution. */
export const centers = orgSchema.table("centers", {
  id: text("id").primaryKey(),
  institutionId: text("institution_id").notNull().references(() => institutions.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  code: text("code").notNull(),
  city: text("city").notNull().default(""),
  address: text("address").notNull().default(""),
  phone: text("phone").notNull().default(""),
  // Optional, as the center's own (8 Dec 2026: GST number is per center, not per institution).
  gstNo: text("gst_no").notNull().default(""),
  // Two-letter ISO code (11 Dec 2026): phone boxes at the center start on its dialling code (lib/phone.ts).
  country: text("country").notNull().default("IN"),
  active: boolean("active").notNull().default(true),
  createdAt: text("created_at").notNull(),
  // A small WebP or PNG (at most 64 KB, longest side 256 px), served with a long cache keyed by logo_hash. None: the app's logo.
  logo: bytea("logo"),
  logoType: text("logo_type"),
  logoHash: text("logo_hash"),
  // The colour theme its manager chose (lib/themes.ts). Everyone working at the center sees the app in it.
  theme: text("theme").notNull().default("navy"),
  // When it takes calls (lib/enquiry-schedule.ts Calendar): days 0 Sunday … 6 Saturday, parts of the day in minutes.
  callDays: smallint("call_days").array().notNull().default(sql`'{1,2,3,4,5,6}'`),
  callWindows: jsonb("call_windows").$type<Array<{ name: string; from: number; to: number }>>().notNull()
    .default(sql`'[{"name":"Morning","from":540,"to":720},{"name":"Afternoon","from":720,"to":900},{"name":"Evening","from":900,"to":1080}]'`),
  // Deleted: also closed (active = false), hidden everywhere, restorable for 30 days. The row stays so past sales keep it.
  deletedAt: text("deleted_at"),
}, table => [uniqueIndex("uq_centers_code").on(table.institutionId, sql`lower(${table.code})`).where(sql`${table.deletedAt} is null`)]);

/** Who works at which center, and as what. One person may work at several centers. */
export const staffCenters = orgSchema.table("staff_centers", {
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  centerId: text("center_id").notNull().references(() => centers.id, { onDelete: "cascade" }),
  role: text("role").notNull(), // "manager" | "sales"
  addedBy: integer("added_by"),
  addedAt: text("added_at").notNull(),
}, table => [
  primaryKey({ columns: [table.userId, table.centerId] }),
  index("idx_staff_centers_center").on(table.centerId),
  check("ck_staff_centers_role", sql`${table.role} in ('manager', 'sales')`),
]);

/** A day off: the whole center closed (no user) or one person away. Saving one moves the calls due then (lib/days-off.ts). */
export const daysOff = orgSchema.table("days_off", {
  id: text("id").primaryKey(),
  centerId: text("center_id").notNull().references(() => centers.id, { onDelete: "cascade" }),
  userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }),
  fromDate: date("from_date", { mode: "string" }).notNull(),
  toDate: date("to_date", { mode: "string" }).notNull(),
  reason: text("reason").notNull().default(""),
  moved: integer("moved").notNull().default(0),
  createdBy: integer("created_by"),
  createdAt: text("created_at").notNull(),
}, table => [
  index("idx_days_off_center").on(table.centerId, table.toDate),
  check("ck_days_off_range", sql`${table.toDate} >= ${table.fromDate} and ${table.toDate} - ${table.fromDate} <= 60`),
]);

/**
 * A center's value tiers, set by its manager: a customer belongs to the highest tier whose minimum their spend reaches.
 * Every center that has tiers has one starting at 0, so everybody has a tier.
 */
export const valueTiers = orgSchema.table("value_tiers", {
  id: text("id").primaryKey(),
  centerId: text("center_id").notNull().references(() => centers.id, { onDelete: "cascade" }),
  label: text("label").notNull(),
  minValue: bigint("min_value", { mode: "number" }).notNull(),
  updatedBy: integer("updated_by"),
  updatedAt: text("updated_at").notNull(),
}, table => [
  uniqueIndex("uq_value_tiers_label").on(table.centerId, sql`lower(${table.label})`),
  uniqueIndex("uq_value_tiers_min").on(table.centerId, table.minValue),
  check("ck_value_tiers_min", sql`${table.minValue} >= 0`),
]);

/* ------------------------------------------------------------------ customers and what they bought (schema sales) */

/** One person per phone number within an institution, however many centers they buy at. One table per institution. */
export const customers = salesSchema.table("customers", {
  id: text("id").notNull(),
  institutionId: text("institution_id").notNull().references(() => institutions.id, { onDelete: "cascade" }),
  // As enquiries keep them: 9876543210, or +447700900123 abroad.
  phone: text("phone").notNull(),
  name: text("name").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, table => [primaryKey({ columns: [table.id, table.institutionId] }), uniqueIndex("uq_customers_phone").on(table.institutionId, table.phone)]);

/**
 * One sale at one center: from an enquiry marked sold, a walk-in added by hand, or a row of an uploaded file. A
 * customer's tier at a center is their spend there over the last 12 months, against that center's value tiers.
 */
export const purchases = salesSchema.table("purchases", {
  id: text("id").notNull(),
  customerId: text("customer_id").notNull(),
  centerId: text("center_id").notNull().references(() => centers.id),
  // The institution's table it lives in (always the center's institution).
  institutionId: text("institution_id").notNull(),
  // The enquiry it closed (enquiries.enquiries.id); reopening that enquiry removes the purchase.
  enquiryId: text("enquiry_id"),
  value: bigint("value", { mode: "number" }).notNull(),
  // org.categories ids, at least one.
  categories: text("categories").array().notNull(),
  source: text("source").notNull(), // "ENQUIRY" | "WALK_IN" | "UPLOAD"
  soldBy: integer("sold_by").references(() => users.id),
  boughtAt: timestamp("bought_at", { withTimezone: true, mode: "string" }).notNull(),
  // An uploaded row's fingerprint, so uploading the same file twice adds nothing the second time.
  importKey: text("import_key"),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, table => [
  primaryKey({ columns: [table.id, table.institutionId, table.centerId] }),
  foreignKey({ columns: [table.customerId, table.institutionId], foreignColumns: [customers.id, customers.institutionId] }).onDelete("cascade"),
  uniqueIndex("uq_purchases_enquiry").on(table.enquiryId, table.institutionId, table.centerId),
  uniqueIndex("uq_purchases_import").on(table.centerId, table.importKey, table.institutionId),
  index("idx_purchases_center").on(table.centerId, table.boughtAt),
  index("idx_purchases_customer").on(table.customerId),
  index("idx_purchases_sold_by").on(table.soldBy),
  check("ck_purchases_value", sql`${table.value} > 0`),
  check("ck_purchases_source", sql`${table.source} in ('ENQUIRY', 'WALK_IN', 'UPLOAD')`),
  check("ck_purchases_categories", sql`cardinality(${table.categories}) > 0`),
]);

/**
 * Customer lists in Meta, per center: one per value tier ("TIER"), and one with every recent buyer and their spend
 * ("VALUE", Meta's value-based audience). Switched on by administrators; kept in step by the daily job.
 */
export const metaLists = salesSchema.table("meta_lists", {
  id: text("id").primaryKey(),
  centerId: text("center_id").notNull().references(() => centers.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(), // "TIER" | "VALUE" | "LABEL" | "CUSTOM"
  // Empty once the tier is deleted: the job then empties the list in Meta and removes this row.
  tierId: text("tier_id").references(() => valueTiers.id, { onDelete: "set null" }),
  enabled: boolean("enabled").notNull().default(false),
  // LABEL lists (Meta Ads → Audience): one of Meta's audience labels, people who bought (or enquired) in one category
  // or in every category ("ALL"), over the last `days` days. Emptied and removed once its category is deleted.
  label: text("label"),
  scope: text("scope"), // "ALL" | "CATEGORY"
  categoryId: text("category_id").references(() => categories.id, { onDelete: "set null" }),
  days: integer("days"),
  name: text("name"),
  // A 1% Lookalike of this list, made once Meta holds 100 people.
  lookalike: boolean("lookalike").notNull().default(false),
  lookalikeId: text("lookalike_id"),
  lookalikeNote: text("lookalike_note"),
  // CUSTOM lists: which enquiries go in (lib/meta-lists.ts customSources), for excluding them from adverts.
  sources: text("sources").array(),
  metaId: text("meta_id"),
  sent: integer("sent").notNull().default(0),
  syncedAt: timestamp("synced_at", { withTimezone: true, mode: "string" }),
  attemptedAt: timestamp("attempted_at", { withTimezone: true, mode: "string" }),
  failed: boolean("failed").notNull().default(false),
  note: text("note"),
  claimedAt: timestamp("claimed_at", { withTimezone: true, mode: "string" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, table => [
  uniqueIndex("uq_meta_lists_tier").on(table.centerId, table.tierId).where(sql`${table.kind} = 'TIER' and ${table.tierId} is not null`),
  uniqueIndex("uq_meta_lists_value").on(table.centerId).where(sql`${table.kind} = 'VALUE'`),
  check("ck_meta_lists_kind", sql`${table.kind} in ('TIER', 'VALUE', 'LABEL', 'CUSTOM')`),
  check("ck_meta_lists_custom", sql`${table.kind} <> 'CUSTOM' or (cardinality(${table.sources}) between 1 and 40 and ${table.scope} in ('ALL', 'CATEGORY') and ${table.days} between 30 and 1095 and ${table.name} is not null and (${table.label} is null or ${table.label} in ('HIGH_VALUE_CUSTOMERS', 'LOW_VALUE_CUSTOMERS', 'AT_RISK', 'DISENGAGED', 'GENERAL_CUSTOMERS', 'QUALIFIED_LEADS', 'DISQUALIFIED_LEADS', 'ENGAGED_USERS')))`),
  check("ck_meta_lists_label", sql`${table.kind} <> 'LABEL' or (${table.label} in ('HIGH_VALUE_CUSTOMERS', 'LOW_VALUE_CUSTOMERS', 'AT_RISK', 'DISENGAGED', 'GENERAL_CUSTOMERS', 'QUALIFIED_LEADS', 'DISQUALIFIED_LEADS', 'ENGAGED_USERS') and ${table.scope} in ('ALL', 'CATEGORY') and ${table.days} between 30 and 1095 and ${table.name} is not null)`),
  index("idx_meta_lists_center").on(table.centerId),
  uniqueIndex("uq_meta_lists_label_category").on(table.centerId, table.label, table.categoryId, table.days).where(sql`${table.kind} = 'LABEL' and ${table.scope} = 'CATEGORY' and ${table.categoryId} is not null`),
  uniqueIndex("uq_meta_lists_label_all").on(table.centerId, table.label, table.days).where(sql`${table.kind} = 'LABEL' and ${table.scope} = 'ALL'`),
]);

/** Who is in each list in Meta now (scrambled phone only), so each update sends only the changes. */
export const metaListMembers = salesSchema.table("meta_list_members", {
  listId: text("list_id").notNull().references(() => metaLists.id, { onDelete: "cascade" }),
  phoneHash: text("phone_hash").notNull(),
  value: bigint("value", { mode: "number" }),
  institutionId: text("institution_id").notNull(),
  centerId: text("center_id").notNull(),
}, table => [primaryKey({ columns: [table.listId, table.phoneHash, table.institutionId, table.centerId] })]);

/**
 * A customer as one center sees them, kept up to date from purchases by the database (sales.refresh_center_customer);
 * spend_12m is refreshed daily too, as old purchases age out. What the Customers screen and tiers read.
 */
export const centerCustomers = salesSchema.table("center_customers", {
  institutionId: text("institution_id").notNull(),
  centerId: text("center_id").notNull(),
  customerId: text("customer_id").notNull(),
  firstBoughtAt: timestamp("first_bought_at", { withTimezone: true, mode: "string" }).notNull(),
  lastBoughtAt: timestamp("last_bought_at", { withTimezone: true, mode: "string" }).notNull(),
  visits: integer("visits").notNull(),
  lifetime: bigint("lifetime", { mode: "number" }).notNull(),
  spend12m: bigint("spend_12m", { mode: "number" }).notNull(),
  categories: text("categories").array().notNull().default(sql`'{}'`),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, table => [primaryKey({ columns: [table.customerId, table.institutionId, table.centerId] })]);

/**
 * Everyone a center knows, enquired or bought, ready for Meta: scrambled phone and country only. Kept up to date by
 * the database from enquiries, center customers and the opt-out list (audience.refresh_person). Never write to it.
 */
export const people = audienceSchema.table("people", {
  institutionId: text("institution_id").notNull(),
  centerId: text("center_id").notNull(),
  phoneHash: text("phone_hash").notNull(),
  countryHash: text("country_hash"),
  enquiries: integer("enquiries").notNull().default(0),
  firstEnquiryAt: timestamp("first_enquiry_at", { withTimezone: true, mode: "string" }),
  lastEnquiryAt: timestamp("last_enquiry_at", { withTimezone: true, mode: "string" }),
  lastStatus: text("last_status"),
  lastSource: text("last_source"),
  enquiryCategories: text("enquiry_categories").array().notNull().default(sql`'{}'`),
  visits: integer("visits").notNull().default(0),
  firstBoughtAt: timestamp("first_bought_at", { withTimezone: true, mode: "string" }),
  lastBoughtAt: timestamp("last_bought_at", { withTimezone: true, mode: "string" }),
  lifetime: bigint("lifetime", { mode: "number" }).notNull().default(0),
  spend12m: bigint("spend_12m", { mode: "number" }).notNull().default(0),
  boughtCategories: text("bought_categories").array().notNull().default(sql`'{}'`),
  optedOut: boolean("opted_out").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, table => [primaryKey({ columns: [table.phoneHash, table.institutionId, table.centerId] })]);
