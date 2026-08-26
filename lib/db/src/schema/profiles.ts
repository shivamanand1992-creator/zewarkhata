import { pgTable, text, serial, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const profilesTable = pgTable("profiles", {
  id: serial("id").primaryKey(),
  userId: text("user_id").notNull().unique(),
  shopName: text("shop_name").notNull(),
  shopAddress: text("shop_address").notNull(),
  gstNumber: text("gst_number").notNull(),
  upiId: text("upi_id").notNull(),
  state: text("state").notNull(),
  phone: text("phone"),
  email: text("email"),
  // Data URI (e.g. "data:image/png;base64,...") of the shop's own logo, shown
  // on that shop's invoice PDFs. Stored inline rather than in object storage
  // since logos are small (validated client-side, capped ~300KB) and this
  // avoids standing up a storage bucket for the pilot. Revisit if per-shop
  // assets grow beyond a logo.
  logoUrl: text("logo_url"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertProfileSchema = createInsertSchema(profilesTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertProfile = z.infer<typeof insertProfileSchema>;
export type Profile = typeof profilesTable.$inferSelect;
